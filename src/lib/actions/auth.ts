"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { LOCALE_COOKIE } from "@/i18n/request";
import {
  SESSION_COOKIE,
  clearSessionCookie,
  clientIp,
  createSession,
  currentUser,
  destroySession,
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

export async function login(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async () => {
    const email = str(formData, "email").trim().toLowerCase();
    if (!rateLimit(`login:${await clientIp()}:${email}`, 5, 15 * 60_000)) return { error: "rateLimited" };
    const user = await users.authenticate(email, str(formData, "password"));
    if (!user) return { error: "badLogin" };
    await setSessionCookie(await createSession(user.id));
    await setLocaleCookie(user.locale);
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
    if (!rateLimit(`invite:${await clientIp()}`, 10, 60 * 60_000)) return { error: "rateLimited" };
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
