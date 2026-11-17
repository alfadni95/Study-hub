"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { LOCALE_COOKIE, THEME_COOKIE } from "@/i18n/request";
import {
  SESSION_COOKIE,
  clearSessionCookie,
  clientIp,
  createSession,
  currentUser,
  destroySession,
  loginAllowed,
  rateLimit,
  requireUser,
  setSessionCookie,
  sha256,
} from "../auth";
import * as users from "../services/users";
import { type ActionState, run, str } from "./helpers";

async function setLocaleCookie(locale: string) {
  (await cookies()).set(LOCALE_COOKIE, locale === "en" ? "en" : "ar", { path: "/", maxAge: 31_536_000, sameSite: "lax" });
}

async function setThemeCookie(theme: string) {
  (await cookies()).set(THEME_COOKIE, theme === "light" || theme === "dark" ? theme : "system", { path: "/", maxAge: 31_536_000, sameSite: "lax" });
}

export async function switchTheme(formData: FormData): Promise<void> {
  const user = await currentUser();
  if (!user) return;
  await setThemeCookie(await users.setTheme(user.id, str(formData, "theme")));
  revalidatePath("/", "layout");
}

export async function login(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async () => {
    const email = str(formData, "email").trim().toLowerCase();
    if (!loginAllowed(await clientIp(), email)) return { error: "rateLimited" };
    const user = await users.authenticate(email, str(formData, "password"));
    if (!user) return { error: "badLogin" };
    await setSessionCookie(await createSession(user.id));
    await setLocaleCookie(user.locale);
    await setThemeCookie(user.theme);
    redirect("/");
  });
}

export async function logout(): Promise<void> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) await destroySession(token);
  await clearSessionCookie();
  redirect("/login");
}

export async function acceptInvite(token: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async () => {
    // A whole class may join from one campus network, so this limit is generous;
    // invite links are long random tokens and cannot be guessed.
    if (!rateLimit(`invite:${await clientIp()}`, 100, 60 * 60_000)) return { error: "rateLimited" };
    if (str(formData, "password").length < 8) return { error: "passwordShort" };
    const locale = (await cookies()).get(LOCALE_COOKIE)?.value === "en" ? "en" : "ar";
    const user = await users.acceptInvite(token, {
      name: str(formData, "name"),
      email: str(formData, "email"),
      password: str(formData, "password"),
    });
    await users.setLocale(user.id, locale);
    await setSessionCookie(await createSession(user.id));
    redirect("/");
  });
}

/** Header language switch; works before and after login. */
export async function switchLocale(formData: FormData): Promise<void> {
  const locale = str(formData, "locale") === "en" ? "en" : "ar";
  const user = await currentUser();
  if (user) await users.setLocale(user.id, locale);
  await setLocaleCookie(locale);
  revalidatePath("/", "layout");
}

export async function changePassword(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireUser();
    if (str(formData, "new").length < 8) return { error: "passwordShort" };
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    const changed = await users.changePassword(user, str(formData, "current"), str(formData, "new"), token ? sha256(token) : undefined);
    return changed ? { ok: true } : { error: "wrongPassword" };
  });
}
