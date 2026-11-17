import type { ApiToken, User } from "@/generated/prisma/client";
import { ForbiddenError, randomToken, sha256 } from "../auth";
import { db } from "../db";
import { isAdmin } from "../permissions";

// Bearer tokens for the admin API. A token acts as the admin who created it.

type Actor = Pick<User, "id" | "role">;
const PREFIX = "shk_";

export async function createApiToken(actor: Actor, name: string): Promise<{ token: string; row: ApiToken }> {
  if (!isAdmin(actor)) throw new ForbiddenError();
  const token = PREFIX + randomToken();
  const row = await db.apiToken.create({
    data: { name: name.trim().slice(0, 100) || "token", tokenHash: sha256(token), createdById: actor.id },
  });
  return { token, row };
}

export async function listApiTokens(actor: Actor) {
  if (!isAdmin(actor)) throw new ForbiddenError();
  return db.apiToken.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, createdAt: true, lastUsedAt: true, revokedAt: true, createdBy: { select: { name: true } } },
  });
}

export async function revokeApiToken(actor: Actor, id: string): Promise<void> {
  if (!isAdmin(actor)) throw new ForbiddenError();
  await db.apiToken.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
}

/** The admin a valid `Authorization: Bearer shk_…` header belongs to, or null. */
export async function userFromBearer(header: string | null): Promise<User | null> {
  const match = /^Bearer (shk_[A-Za-z0-9_-]+)$/.exec(header ?? "");
  if (!match) return null;
  const row = await db.apiToken.findUnique({ where: { tokenHash: sha256(match[1]) }, include: { createdBy: true } });
  if (!row || row.revokedAt || !row.createdBy.active || !isAdmin(row.createdBy)) return null;
  await db.apiToken.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } });
  return row.createdBy;
}
