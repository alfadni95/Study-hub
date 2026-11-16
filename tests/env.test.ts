import { describe, expect, test } from "vitest";
import { parseEnv } from "@/lib/env";
import { db } from "@/lib/db";
import { seedAdmin } from "@/lib/seed";

const base = {
  APP_URL: "https://hub.example.com",
  SESSION_SECRET: "x".repeat(32),
  ADMIN_EMAIL: "a@example.com",
  ADMIN_PASSWORD: "password-123",
};

describe("env", () => {
  test("rejects a SESSION_SECRET shorter than 32 characters", () => {
    expect(() => parseEnv({ ...base, SESSION_SECRET: "short" })).toThrow(/SESSION_SECRET/);
  });
  test("MAX_UPLOAD_MB defaults to 500", () => {
    expect(parseEnv(base).MAX_UPLOAD_MB).toBe(500);
  });
  test("MAX_UPLOAD_MB is read as a number", () => {
    expect(parseEnv({ ...base, MAX_UPLOAD_MB: "50" }).MAX_UPLOAD_MB).toBe(50);
  });
});

describe("seedAdmin", () => {
  test("creates exactly one admin and does nothing the second time", async () => {
    await seedAdmin();
    await seedAdmin();
    const admins = await db.user.findMany({ where: { role: "ADMIN" } });
    expect(admins).toHaveLength(1);
    expect(admins[0].email).toBe("admin@example.com");
    expect(admins[0].passwordHash).not.toContain("admin-password-1");
  });
});
