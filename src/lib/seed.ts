import { db } from "./db";
import { env } from "./env";
import { hashPassword } from "./password";

/** Creates the first admin from ADMIN_EMAIL / ADMIN_PASSWORD, only when no admin exists yet. */
export async function seedAdmin(): Promise<void> {
  if (await db.user.findFirst({ where: { role: "ADMIN" } })) return;
  const email = env.ADMIN_EMAIL.toLowerCase();
  const passwordHash = await hashPassword(env.ADMIN_PASSWORD);
  await db.user.upsert({
    where: { email },
    update: { role: "ADMIN", active: true },
    create: { email, name: "Admin", passwordHash, role: "ADMIN" },
  });
}
