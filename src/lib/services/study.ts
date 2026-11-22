import { z } from "zod";
import type { User } from "@/generated/prisma/client";
import { db } from "../db";
import { NotFoundError, getLecture } from "./content";

type Actor = Pick<User, "id" | "role">;

/** Remembers the page a student last viewed in a document. */
export async function saveDocumentPage(user: Actor, resourceId: string, page: number): Promise<void> {
  const pageNumber = z.number().int().min(1).max(100_000).parse(page);
  const resource = await db.resource.findUnique({ where: { id: resourceId }, select: { lectureId: true, courseId: true } });
  // A course file is open to every logged-in user; a lecture document follows its lecture.
  const visible = resource?.courseId ? true : resource?.lectureId ? Boolean(await getLecture(resource.lectureId, user)) : false;
  if (!visible) throw new NotFoundError();
  await db.documentPosition.upsert({
    where: { userId_resourceId: { userId: user.id, resourceId } },
    update: { page: pageNumber },
    create: { userId: user.id, resourceId, page: pageNumber },
  });
}

// ---- video / audio position ----

export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

/** Remembers where a student stopped in a recording (real media time, not affected by speed). */
export async function saveMediaProgress(user: Actor, resourceId: string, position: number, duration: number): Promise<void> {
  const total = z.number().positive().finite().parse(duration);
  const at = Math.min(z.number().min(0).finite().parse(position), total);
  const resource = await db.resource.findUnique({ where: { id: resourceId }, select: { lectureId: true, kind: true } });
  if (!resource?.lectureId || !["VIDEO", "AUDIO"].includes(resource.kind) || !(await getLecture(resource.lectureId, user))) throw new NotFoundError();
  await db.mediaProgress.upsert({
    where: { userId_resourceId: { userId: user.id, resourceId } },
    update: { position: at, duration: total },
    create: { userId: user.id, resourceId, position: at, duration: total },
  });
}

/** The student's saved positions in one lecture, by resource id. */
export async function mediaPositions(user: Actor, lectureId: string): Promise<Record<string, { position: number; duration: number }>> {
  const rows = await db.mediaProgress.findMany({ where: { userId: user.id, resource: { lectureId } } });
  return Object.fromEntries(rows.map((row) => [row.resourceId, { position: row.position, duration: row.duration }]));
}

export async function setPlaybackSpeed(user: Actor, speed: number): Promise<void> {
  if (!SPEEDS.includes(speed)) throw new Error("Unsupported speed");
  await db.user.update({ where: { id: user.id }, data: { playbackSpeed: speed } });
}

/**
 * For lecture cards: how far (0–1) the student is through each lecture's main recording —
 * the first video, or the first audio when there is no video. Lectures never played are absent.
 */
export async function lectureWatched(user: Actor, lectureIds: string[]): Promise<Record<string, number>> {
  const rows = await db.mediaProgress.findMany({
    where: { userId: user.id, resource: { lectureId: { in: lectureIds } } },
    include: { resource: { select: { lectureId: true, kind: true, position: true } } },
  });
  const best = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const lectureId = row.resource.lectureId;
    if (!lectureId) continue; // the query only matches lecture resources
    const current = best.get(lectureId);
    const rank = (r: (typeof rows)[number]) => (r.resource.kind === "VIDEO" ? 0 : 1) * 1000 + r.resource.position;
    if (!current || rank(row) < rank(current)) best.set(lectureId, row);
  }
  return Object.fromEntries([...best].map(([lectureId, row]) => [lectureId, row.duration > 0 ? Math.min(1, row.position / row.duration) : 0]));
}
