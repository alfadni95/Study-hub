import { expect, test } from "vitest";
import { db } from "@/lib/db";
import { setTheme } from "@/lib/services/users";
import { makeUser } from "./helpers/factory";

test("a user's theme is saved; only system, light and dark are accepted", async () => {
  const user = await makeUser();
  expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).theme).toBe("system");
  await setTheme(user.id, "dark");
  expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).theme).toBe("dark");
  await expect(setTheme(user.id, "blue")).rejects.toThrow();
  expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).theme).toBe("dark");
});
