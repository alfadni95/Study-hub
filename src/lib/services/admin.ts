import fs from "node:fs";
import { db } from "../db";
import { paths } from "../env";

export function diskUsage(total: number, free: number) {
  const usedPercent = total > 0 ? Math.round(((total - free) / total) * 100) : 0;
  // The warning uses the exact figure, so 80.1% warns even though it shows as 80%.
  return { total, free, usedPercent, warning: total > 0 && (total - free) / total > 0.8 };
}

/** Space used by videos and by other uploads, the database size, and how full the disk is. */
export async function storageSummary() {
  const groups = await db.storedFile.groupBy({ by: ["mime"], _sum: { size: true } });
  let videoBytes = 0;
  let otherBytes = 0;
  for (const group of groups) {
    const bytes = Number(group._sum.size ?? 0);
    if (group.mime.startsWith("video/")) videoBytes += bytes;
    else otherBytes += bytes;
  }
  const databaseBytes = (await fs.promises.stat(paths.db).catch(() => ({ size: 0 }))).size;
  const stats = await fs.promises.statfs(paths.root).catch(() => null);
  const disk = stats ? diskUsage(stats.blocks * stats.bsize, stats.bavail * stats.bsize) : diskUsage(0, 0);
  return { videoBytes, otherBytes, databaseBytes, disk };
}

/** 1536 → "1.5 KB". Latin digits in both languages. */
export function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/** Video uploads that have not finished yet (a finished one keeps its record for a while). */
export function uploadsInProgress() {
  return db.upload.findMany({ where: { resourceId: null }, orderBy: { updatedAt: "desc" }, include: { user: { select: { name: true } } } });
}
