import { expect, test } from "vitest";
import { createSession } from "@/lib/auth";
import { listBackups } from "@/lib/backup";
import { db } from "@/lib/db";
import { housekeeping } from "@/lib/housekeeping";
import { makeUser } from "./helpers/factory";

test("hourly housekeeping removes expired sessions and old finished jobs, and makes the nightly backup", async () => {
  const user = await makeUser();
  await createSession(user.id);
  await createSession(user.id);
  const [expired] = await db.session.findMany({ where: { userId: user.id } });
  await db.session.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  const old = new Date(Date.now() - 40 * 86_400_000);
  const oldDone = await db.job.create({ data: { type: "x", payload: "{}", status: "DONE", finishedAt: old, createdAt: old } });
  const oldQueued = await db.job.create({ data: { type: "x", payload: "{}", status: "QUEUED", createdAt: old } });
  const recentDone = await db.job.create({ data: { type: "x", payload: "{}", status: "DONE", finishedAt: new Date() } });

  await housekeeping(new Date("2026-11-25T02:00:00Z")); // 05:00 in Riyadh

  expect(await db.session.count({ where: { userId: user.id } })).toBe(1);
  const left = (await db.job.findMany({ where: { id: { in: [oldDone.id, oldQueued.id, recentDone.id] } } })).map((j) => j.id);
  expect(left.sort()).toEqual([oldQueued.id, recentDone.id].sort());
  expect((await listBackups()).some((b) => b.name.startsWith("db-2026-11-25-"))).toBe(true);
});
