import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { User } from "@/generated/prisma/client";
import { db } from "./db";
import { env } from "./env";
import type { Role } from "./permissions";

export { hashPassword, verifyPassword } from "./password";

export const SESSION_COOKIE = "sh_session";
const SESSION_DAYS = 30;

export class ForbiddenError extends Error {
  constructor(message = "Forbidden") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
export const randomToken = () => randomBytes(32).toString("base64url");

// ---- sessions (database) ----

export async function createSession(userId: string): Promise<string> {
  const token = randomToken();
  await db.session.create({
    data: { tokenHash: sha256(token), userId, expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000) },
  });
  return token;
}

export async function getUserFromToken(token: string | undefined | null): Promise<User | null> {
  if (!token) return null;
  const session = await db.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
  if (!session || session.expiresAt <= new Date() || !session.user.active) return null;
  return session.user;
}

export async function destroySession(token: string): Promise<void> {
  await db.session.deleteMany({ where: { tokenHash: sha256(token) } });
}

// ---- cookies / request ----

export async function setSessionCookie(token: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env.APP_URL.startsWith("https://"),
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function currentUser(): Promise<User | null> {
  return getUserFromToken((await cookies()).get(SESSION_COOKIE)?.value);
}

/** For pages and server actions: sends anonymous visitors to the login page. */
export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireRole(...roles: Role[]): Promise<User> {
  const user = await requireUser();
  if (!roles.includes(user.role as Role)) throw new ForbiddenError();
  return user;
}

/** For pages: people without the role get the ordinary "not found" page. */
export async function requirePageRole(...roles: Role[]): Promise<User> {
  const user = await requireUser();
  if (!roles.includes(user.role as Role)) notFound();
  return user;
}

/** For route handlers: reads the session cookie from the request itself. */
export function userFromRequest(request: Request): Promise<User | null> {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.split(/;\s*/).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  return getUserFromToken(match ? decodeURIComponent(match.slice(SESSION_COOKIE.length + 1)) : null);
}

/** CSRF check for route handlers: a browser mutation must come from our own origin. */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === new URL(env.APP_URL).host;
  } catch {
    return false;
  }
}

/**
 * The visitor's address from X-Forwarded-For. Our reverse proxy appends the address it saw, so
 * the last entry is the trustworthy one; earlier entries can be typed in by the client.
 */
export function ipFromForwarded(forwarded: string | null): string {
  const last = forwarded?.split(",").pop()?.trim();
  return last || "unknown";
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return ipFromForwarded(h.get("x-forwarded-for") ?? h.get("x-real-ip"));
}

// ---- rate limit (in memory; one container) ----

const hits = new Map<string, number[]>();

/** Returns true when the attempt is allowed. `now` is injectable for tests. */
export function rateLimit(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) {
    for (const [k, times] of hits) if (times.every((t) => now - t >= windowMs)) hits.delete(k);
  }
  return true;
}

/**
 * Login attempts: 5 per 15 minutes for one email from one address, and 20 per hour for one
 * email from anywhere (so changing address does not allow unlimited guessing).
 */
export function loginAllowed(ip: string, email: string, now = Date.now()): boolean {
  const perAddress = rateLimit(`login:${ip}:${email}`, 5, 15 * 60_000, now);
  const perEmail = rateLimit(`login-email:${email}`, 20, 60 * 60_000, now);
  return perAddress && perEmail;
}
