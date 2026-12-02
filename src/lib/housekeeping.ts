import { runNightlyBackup } from "./backup";
import { db } from "./db";
import { deleteOldNotifications, sweepDeadlines } from "./services/notifications";
import { cleanStaleUploads } from "./services/uploads";

/** Run once an hour: small clean-ups and the nightly database backup. */
export async function housekeeping(now = new Date()): Promise<void> {
  await db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await db.job.deleteMany({ where: { status: { in: ["DONE", "FAILED"] }, finishedAt: { lt: new Date(Date.now() - 30 * 86_400_000) } } });
  await cleanStaleUploads();
  await deleteOldNotifications(now);
  // Deadline reminders reach phones even if the student never opens the site; a failure here must
  // not skip the backup below.
  await sweepDeadlines(now).catch((error) => console.error("deadline sweep:", error instanceof Error ? error.message : "unknown error"));
  await runNightlyBackup(now);
}

export function startHousekeeping(): void {
  const run = () => void housekeeping().catch((error) => console.error("housekeeping:", error instanceof Error ? error.message : "unknown error"));
  run();
  setInterval(run, 3_600_000).unref();
}
