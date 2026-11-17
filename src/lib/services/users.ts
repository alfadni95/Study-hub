import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Invite, User } from "@/generated/prisma/client";
import { ForbiddenError, randomToken, sha256 } from "../auth";
import { db } from "../db";
import { hashPassword, verifyPassword } from "../password";
import { isAdmin } from "../permissions";

export class InviteInvalidError extends Error {
  constructor() {
    super("This invite link is not valid any more.");
    this.name = "InviteInvalidError";
  }
}
export class EmailTakenError extends Error {
  constructor() {
    super("This email already has an account.");
    this.name = "EmailTakenError";
  }
}

type Actor = Pick<User, "id" | "role">;
function assertAdmin(actor: Actor) {
  if (!isAdmin(actor)) throw new ForbiddenError();
}

export const passwordSchema = z.string().min(8).max(200);
const inviteInput = z.object({
  role: z.enum(["ADMIN", "INSTRUCTOR", "STUDENT"]),
  expiresInDays: z.coerce.number().int().min(1).max(365),
  maxUses: z.coerce.number().int().min(1).max(1000),
});
const acceptInput = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email().max(200),
  password: passwordSchema,
});

export async function createInvite(actor: Actor, input: z.input<typeof inviteInput>): Promise<{ token: string; invite: Invite }> {
  assertAdmin(actor);
  const data = inviteInput.parse(input);
  const token = randomToken();
  const invite = await db.invite.create({
    data: {
      tokenHash: sha256(token),
      role: data.role,
      maxUses: data.maxUses,
      expiresAt: new Date(Date.now() + data.expiresInDays * 86_400_000),
      createdById: actor.id,
    },
  });
  return { token, invite };
}

export async function deleteInvite(actor: Actor, inviteId: string): Promise<void> {
  assertAdmin(actor);
  await db.invite.deleteMany({ where: { id: inviteId } });
}

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

/** Takes one use of the invite atomically; throws when it is unknown, expired or used up. */
export async function consumeInvite(token: string, tx: Tx | typeof db = db): Promise<Invite> {
  const tokenHash = sha256(token);
  const { count } = await tx.invite.updateMany({
    where: { tokenHash, expiresAt: { gt: new Date() }, uses: { lt: db.invite.fields.maxUses } },
    data: { uses: { increment: 1 } },
  });
  if (count !== 1) throw new InviteInvalidError();
  return tx.invite.findUniqueOrThrow({ where: { tokenHash } });
}

/** For showing the invite page: is this link still usable? */
export async function findUsableInvite(token: string): Promise<Invite | null> {
  const invite = await db.invite.findUnique({ where: { tokenHash: sha256(token) } });
  if (!invite || invite.expiresAt <= new Date() || invite.uses >= invite.maxUses) return null;
  return invite;
}

export async function acceptInvite(token: string, input: z.input<typeof acceptInput>): Promise<User> {
  const data = acceptInput.parse(input);
  const passwordHash = await hashPassword(data.password);
  return db.$transaction(async (tx) => {
    const invite = await consumeInvite(token, tx);
    if (await tx.user.findUnique({ where: { email: data.email } })) throw new EmailTakenError();
    return tx.user.create({ data: { name: data.name, email: data.email, passwordHash, role: invite.role } });
  });
}

export async function authenticate(email: string, password: string): Promise<User | null> {
  const user = await db.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user || !user.active) return null;
  return (await verifyPassword(user.passwordHash, password)) ? user : null;
}

export async function setUserActive(actor: Actor, userId: string, active: boolean): Promise<void> {
  assertAdmin(actor);
  if (userId === actor.id && !active) throw new Error("You cannot deactivate your own account.");
  await db.user.update({ where: { id: userId }, data: { active } });
  if (!active) await db.session.deleteMany({ where: { userId } });
}

export async function setUserRole(actor: Actor, userId: string, role: string): Promise<void> {
  assertAdmin(actor);
  if (userId === actor.id) throw new Error("You cannot change your own role.");
  await db.user.update({ where: { id: userId }, data: { role: z.enum(["ADMIN", "INSTRUCTOR", "STUDENT"]).parse(role) } });
}

export async function resetPassword(actor: Actor, userId: string): Promise<{ tempPassword: string }> {
  assertAdmin(actor);
  const tempPassword = randomBytes(9).toString("base64url");
  await db.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(tempPassword) } });
  await db.session.deleteMany({ where: { userId } });
  return { tempPassword };
}

/** Changes the user's own password and signs out their other sessions. */
export async function changePassword(user: User, oldPassword: string, newPassword: string, keepTokenHash?: string): Promise<boolean> {
  if (!(await verifyPassword(user.passwordHash, oldPassword))) return false;
  const passwordHash = await hashPassword(passwordSchema.parse(newPassword));
  await db.user.update({ where: { id: user.id }, data: { passwordHash } });
  await db.session.deleteMany({ where: { userId: user.id, NOT: keepTokenHash ? { tokenHash: keepTokenHash } : undefined } });
  return true;
}

export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

export async function setTheme(userId: string, theme: string): Promise<Theme> {
  const value = z.enum(THEMES).parse(theme);
  await db.user.update({ where: { id: userId }, data: { theme: value } });
  return value;
}

export async function setLocale(userId: string, locale: string): Promise<void> {
  await db.user.update({ where: { id: userId }, data: { locale: z.enum(["ar", "en"]).parse(locale) } });
}
