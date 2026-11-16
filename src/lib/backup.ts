import fs from "node:fs";
import path from "node:path";
import { db } from "./db";
import { paths } from "./env";

// Nightly copies of the database in DATA_DIR/backups. Uploaded files are not included.

const NAME = /^db-(\d{4}-\d{2}-\d{2})-\d{4}\.sqlite$/;
const KEEP = 7;

/** "2026-11-20-0330" in Riyadh time (UTC+3). */
const stamp = (now: Date) => new Date(now.getTime() + 3 * 3_600_000).toISOString().slice(0, 16).replace("T", "-").replace(":", "");

export async function listBackups(): Promise<{ name: string; size: number }[]> {
  const entries = await fs.promises.readdir(paths.backups).catch(() => [] as string[]);
  const names = entries.filter((name) => NAME.test(name)).sort().reverse();
  return Promise.all(names.map(async (name) => ({ name, size: (await fs.promises.stat(path.join(paths.backups, name))).size })));
}

/** Writes a consistent copy of the live database (safe while the site is in use). */
export async function createBackup(now = new Date()): Promise<string> {
  await fs.promises.mkdir(paths.backups, { recursive: true });
  const name = `db-${stamp(now)}.sqlite`;
  const target = path.join(paths.backups, name);
  await fs.promises.rm(target, { force: true });
  await db.$executeRawUnsafe(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
  await pruneBackups();
  return name;
}

export async function pruneBackups(): Promise<void> {
  const extra = (await listBackups()).slice(KEEP);
  await Promise.all(extra.map((backup) => fs.promises.rm(path.join(paths.backups, backup.name), { force: true })));
}

/** True when it is past 03:00 in Riyadh and today has no backup yet. */
export function backupDue(now: Date, existingNames: string[]): boolean {
  const today = stamp(now).slice(0, 10);
  const hour = Number(stamp(now).slice(11, 13));
  return hour >= 3 && !existingNames.some((name) => NAME.exec(name)?.[1] === today);
}

export async function runNightlyBackup(now = new Date()): Promise<void> {
  if (backupDue(now, (await listBackups()).map((b) => b.name))) await createBackup(now);
}

/** The path of a backup, only if the name has the backup form and the file exists. */
export function backupPath(name: string): string | null {
  if (!NAME.test(name)) return null;
  const file = path.join(paths.backups, name);
  return fs.existsSync(file) ? file : null;
}
