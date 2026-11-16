import { describe, expect, test } from "vitest";
import { db } from "@/lib/db";
import {
  createSession,
  destroySession,
  getUserFromToken,
  hashPassword,
  rateLimit,
  verifyPassword,
} from "@/lib/auth";
import { makeUser } from "./helpers/factory";

describe("passwords", () => {
  test("the right password verifies and a wrong one does not", async () => {
    const hash = await hashPassword("correct horse");
    expect(await verifyPassword(hash, "correct horse")).toBe(true);
    expect(await verifyPassword(hash, "wrong horse")).toBe(false);
  });
});

describe("sessions", () => {
  test("a session token round-trips to its user", async () => {
    const user = await makeUser();
    const token = await createSession(user.id);
    expect((await getUserFromToken(token))?.id).toBe(user.id);
  });

  test("the raw token is not stored in the database", async () => {
    const user = await makeUser();
    const token = await createSession(user.id);
    const rows = await db.session.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).not.toBe(token);
  });

  test("an expired session returns null", async () => {
    const user = await makeUser();
    const token = await createSession(user.id);
    await db.session.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await getUserFromToken(token)).toBeNull();
  });

  test("a deactivated user's valid token returns null", async () => {
    const user = await makeUser();
    const token = await createSession(user.id);
    await db.user.update({ where: { id: user.id }, data: { active: false } });
    expect(await getUserFromToken(token)).toBeNull();
  });

  test("an unknown or empty token returns null", async () => {
    expect(await getUserFromToken("nope")).toBeNull();
    expect(await getUserFromToken("")).toBeNull();
  });

  test("a destroyed session no longer works", async () => {
    const user = await makeUser();
    const token = await createSession(user.id);
    await destroySession(token);
    expect(await getUserFromToken(token)).toBeNull();
  });
});

describe("rateLimit", () => {
  test("allows 5 attempts and blocks the 6th inside the window", () => {
    const key = `k-${Math.random()}`;
    for (let i = 0; i < 5; i++) expect(rateLimit(key, 5, 60_000)).toBe(true);
    expect(rateLimit(key, 5, 60_000)).toBe(false);
  });
  test("a different key is not affected", () => {
    const a = `a-${Math.random()}`;
    for (let i = 0; i < 6; i++) rateLimit(a, 5, 60_000);
    expect(rateLimit(`b-${Math.random()}`, 5, 60_000)).toBe(true);
  });
  test("attempts are allowed again after the window passes", () => {
    const key = `w-${Math.random()}`;
    expect(rateLimit(key, 1, 1, 1000)).toBe(true);
    expect(rateLimit(key, 1, 1, 1000)).toBe(false);
    expect(rateLimit(key, 1, 1, 1002)).toBe(true);
  });
});
