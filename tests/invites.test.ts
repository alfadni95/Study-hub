import { describe, expect, test } from "vitest";
import { db } from "@/lib/db";
import { ForbiddenError, createSession, getUserFromToken, verifyPassword } from "@/lib/auth";
import {
  InviteInvalidError,
  acceptInvite,
  authenticate,
  consumeInvite,
  createInvite,
  resetPassword,
  setUserActive,
} from "@/lib/services/users";
import { makeUser } from "./helpers/factory";

const person = (email: string) => ({ name: "Sara", email, password: "long-enough-1" });

describe("invites", () => {
  test("accepting an invite creates an active user with the invite's role", async () => {
    const admin = await makeUser("ADMIN");
    const { token } = await createInvite(admin, { role: "INSTRUCTOR", expiresInDays: 7, maxUses: 1 });
    const user = await acceptInvite(token, person("Sara@Example.com"));
    expect(user.role).toBe("INSTRUCTOR");
    expect(user.email).toBe("sara@example.com");
    expect(await verifyPassword(user.passwordHash, "long-enough-1")).toBe(true);
  });

  test("the raw invite token is not stored", async () => {
    const admin = await makeUser("ADMIN");
    const { token, invite } = await createInvite(admin, { role: "STUDENT", expiresInDays: 7, maxUses: 1 });
    expect(invite.tokenHash).not.toBe(token);
  });

  test("an expired invite is refused", async () => {
    const admin = await makeUser("ADMIN");
    const { token, invite } = await createInvite(admin, { role: "STUDENT", expiresInDays: 7, maxUses: 5 });
    await db.invite.update({ where: { id: invite.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(acceptInvite(token, person("late@example.com"))).rejects.toBeInstanceOf(InviteInvalidError);
  });

  test("an unknown token is refused", async () => {
    await expect(consumeInvite("not-a-token")).rejects.toBeInstanceOf(InviteInvalidError);
  });

  test("with maxUses 1, two acceptances at the same time: exactly one succeeds", async () => {
    const admin = await makeUser("ADMIN");
    const { token } = await createInvite(admin, { role: "STUDENT", expiresInDays: 7, maxUses: 1 });
    const results = await Promise.allSettled([
      acceptInvite(token, person("race1@example.com")),
      acceptInvite(token, person("race2@example.com")),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const created = await db.user.count({ where: { email: { in: ["race1@example.com", "race2@example.com"] } } });
    expect(created).toBe(1);
  });

  test("a failed acceptance (email already used) does not use up the invite", async () => {
    const admin = await makeUser("ADMIN");
    const existing = await makeUser();
    const { token, invite } = await createInvite(admin, { role: "STUDENT", expiresInDays: 7, maxUses: 1 });
    await expect(acceptInvite(token, person(existing.email))).rejects.toThrow();
    expect((await db.invite.findUnique({ where: { id: invite.id } }))?.uses).toBe(0);
  });

  test("a password shorter than 8 characters is refused", async () => {
    const admin = await makeUser("ADMIN");
    const { token } = await createInvite(admin, { role: "STUDENT", expiresInDays: 7, maxUses: 1 });
    await expect(acceptInvite(token, { name: "A", email: "short@example.com", password: "1234567" })).rejects.toThrow();
  });

  test("only an admin can create invites", async () => {
    for (const role of ["INSTRUCTOR", "STUDENT"] as const) {
      const actor = await makeUser(role);
      await expect(createInvite(actor, { role: "STUDENT", expiresInDays: 7, maxUses: 1 })).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    }
  });
});

describe("user admin", () => {
  test("deactivating a user deletes their sessions", async () => {
    const admin = await makeUser("ADMIN");
    const user = await makeUser();
    const token = await createSession(user.id);
    await setUserActive(admin, user.id, false);
    expect(await db.session.count({ where: { userId: user.id } })).toBe(0);
    expect(await getUserFromToken(token)).toBeNull();
  });

  test("an admin cannot deactivate themselves", async () => {
    const admin = await makeUser("ADMIN");
    await expect(setUserActive(admin, admin.id, false)).rejects.toThrow();
  });

  test("a student cannot deactivate anyone", async () => {
    const student = await makeUser();
    const other = await makeUser();
    await expect(setUserActive(student, other.id, false)).rejects.toBeInstanceOf(ForbiddenError);
  });

  test("resetting a password returns a temporary password that works and logs the user out", async () => {
    const admin = await makeUser("ADMIN");
    const user = await makeUser();
    await createSession(user.id);
    const { tempPassword } = await resetPassword(admin, user.id);
    expect(tempPassword.length).toBeGreaterThanOrEqual(10);
    expect((await authenticate(user.email, tempPassword))?.id).toBe(user.id);
    expect(await db.session.count({ where: { userId: user.id } })).toBe(0);
  });

  test("authenticate refuses a wrong password, an unknown email and a deactivated user", async () => {
    const admin = await makeUser("ADMIN");
    const user = await makeUser();
    const { tempPassword } = await resetPassword(admin, user.id);
    expect(await authenticate(user.email, "wrong-password")).toBeNull();
    expect(await authenticate("nobody@example.com", tempPassword)).toBeNull();
    await setUserActive(admin, user.id, false);
    expect(await authenticate(user.email, tempPassword)).toBeNull();
  });
});
