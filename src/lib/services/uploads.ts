import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { Upload, User } from "@/generated/prisma/client";
import { ForbiddenError } from "../auth";
import { db } from "../db";
import { env, paths } from "../env";
import { FileRejectedError, FileTooLargeError, VIDEO_EXTENSIONS, adoptFile, cleanName, deleteStoredFiles } from "../files";
import { enqueue } from "../jobs";
import { NotFoundError, canManage, nextPosition } from "./content";

// Resumable video upload (tus-style): create → send chunks at the offset the server reports.

type Actor = Pick<User, "id" | "role">;

export const CHUNK_SIZE = 8 * 1024 * 1024;
const STALE_MS = 48 * 3_600_000;
const FINISHED_KEPT_MS = 3_600_000;
const IDLE_MS = 60_000;

export class OffsetMismatchError extends Error {
  constructor(public offset: number) {
    super("The upload is at a different position.");
    this.name = "OffsetMismatchError";
  }
}
export class InsufficientStorageError extends Error {
  constructor() {
    super("There is not enough free disk space.");
    this.name = "InsufficientStorageError";
  }
}

export const maxVideoBytes = () => Math.floor(env.MAX_VIDEO_UPLOAD_GB * 1024 ** 3);
const tmpPath = (upload: Pick<Upload, "tmpName">) => path.join(paths.tmp, upload.tmpName);

async function freeDiskBytes(): Promise<number> {
  const stats = await fs.promises.statfs(paths.root);
  return stats.bavail * stats.bsize;
}

const createInput = z.object({
  lectureId: z.string().min(1),
  name: z.string().min(1).max(300),
  size: z.number().int().positive(),
});

export async function createUpload(actor: Actor, input: unknown, options: { freeBytes?: () => Promise<number> } = {}): Promise<Upload> {
  const data = createInput.parse(input);
  const lecture = await db.lecture.findUnique({ where: { id: data.lectureId } });
  if (!lecture) throw new NotFoundError();
  if (!(await canManage(actor, lecture.courseId))) throw new ForbiddenError();
  const name = cleanName(data.name);
  if (!VIDEO_EXTENSIONS.includes(path.extname(name).slice(1).toLowerCase())) throw new FileRejectedError();
  if (data.size > maxVideoBytes()) throw new FileTooLargeError();
  // Room is needed for the upload itself and, while it is compressed, for the smaller copy too.
  // Refusing now is better than filling the disk (the database lives on it as well).
  if ((await (options.freeBytes ?? freeDiskBytes)()) < data.size * 2) throw new InsufficientStorageError();
  const tmpName = `upload-${randomBytes(16).toString("hex")}.part`;
  await fs.promises.writeFile(path.join(paths.tmp, tmpName), "");
  return db.upload.create({ data: { userId: actor.id, lectureId: lecture.id, originalName: name, size: data.size, tmpName } });
}

/** Only the person who started an upload can continue it. */
async function ownUpload(actor: Actor, id: string): Promise<Upload> {
  const upload = await db.upload.findUnique({ where: { id } });
  if (!upload || upload.userId !== actor.id) throw new NotFoundError();
  return upload;
}

async function currentOffset(upload: Upload): Promise<number> {
  return (await fs.promises.stat(tmpPath(upload)).catch(() => ({ size: 0 }))).size;
}

export type UploadStatus = { offset: number; size: number; done?: boolean; resourceId?: string };

export async function uploadStatus(actor: Actor, id: string): Promise<UploadStatus> {
  const upload = await ownUpload(actor, id);
  const size = Number(upload.size);
  if (upload.resourceId) return { offset: size, size, done: true, resourceId: upload.resourceId };
  return { offset: await currentOffset(upload), size };
}

export async function cancelUpload(actor: Actor, id: string): Promise<void> {
  const upload = await ownUpload(actor, id);
  await db.upload.delete({ where: { id } });
  await fs.promises.rm(tmpPath(upload), { force: true });
}

// One chunk at a time per upload, so two requests can never write to the same file together.
const locks = new Map<string, Promise<unknown>>();
function withLock<T>(id: string, work: () => Promise<T>): Promise<T> {
  const run = (locks.get(id) ?? Promise.resolve()).then(work, work);
  const settled = run.catch(() => undefined);
  locks.set(id, settled);
  void settled.then(() => {
    if (locks.get(id) === settled) locks.delete(id);
  });
  return run;
}

/** Yields the pieces of a body, but gives up when nothing arrives for `idleMs` (a dead connection). */
async function* untilIdle(body: AsyncIterable<Uint8Array>, idleMs: number): AsyncGenerator<Uint8Array> {
  const iterator = body[Symbol.asyncIterator]();
  try {
    for (;;) {
      let timer: NodeJS.Timeout | undefined;
      const idle = new Promise<"idle">((resolve) => {
        timer = setTimeout(() => resolve("idle"), idleMs);
      });
      const next = await Promise.race([iterator.next(), idle]);
      clearTimeout(timer);
      if (next === "idle" || next.done) return;
      yield next.value;
    }
  } finally {
    void iterator.return?.(undefined)?.catch(() => undefined);
  }
}

export type ChunkResult = { offset: number; done: boolean; resourceId?: string };

/** Writes a chunk that must start exactly where the stored bytes end. */
export function appendChunk(
  actor: Actor,
  id: string,
  offset: number,
  body: AsyncIterable<Uint8Array>,
  options: { idleMs?: number } = {},
): Promise<ChunkResult> {
  return withLock(id, async () => {
    const upload = await ownUpload(actor, id);
    const total = Number(upload.size);
    // Already complete (the client missed the final answer and is trying again).
    if (upload.resourceId) return { offset: total, done: true, resourceId: upload.resourceId };
    const lecture = await db.lecture.findUnique({ where: { id: upload.lectureId } });
    if (!lecture || !(await canManage(actor, lecture.courseId))) throw new ForbiddenError();

    const file = tmpPath(upload);
    const startAt = await currentOffset(upload);
    if (offset !== startAt) throw new OffsetMismatchError(startAt);

    // Each piece is written at its own position (never "appended"), so bytes cannot be shifted
    // even if the same chunk were ever written twice. "r+" fails if the upload was cancelled.
    const handle = await fs.promises.open(file, "r+").catch(() => {
      throw new NotFoundError();
    });
    let position = startAt;
    try {
      for await (const piece of untilIdle(body, options.idleMs ?? IDLE_MS)) {
        if (position + piece.length > total) {
          await handle.truncate(startAt);
          throw new FileTooLargeError();
        }
        await handle.write(piece, 0, piece.length, position);
        position += piece.length;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOSPC") {
        await handle.truncate(startAt).catch(() => undefined);
        throw new InsufficientStorageError();
      }
      throw error;
    } finally {
      await handle.close();
    }
    // A connection that drops mid-chunk leaves part of the chunk on disk; that is fine — the
    // client asks for the offset and continues from whatever arrived.
    if (position < total) {
      await db.upload.update({ where: { id }, data: { updatedAt: new Date() } });
      return { offset: position, done: false };
    }
    return { offset: position, done: true, resourceId: await finish(upload) };
  });
}

async function finish(upload: Upload): Promise<string> {
  let stored;
  try {
    stored = await adoptFile(tmpPath(upload), upload.originalName);
    if (stored.kind !== "video") throw new FileRejectedError();
  } catch (error) {
    if (stored) await deleteStoredFiles([stored.id]);
    await fs.promises.rm(tmpPath(upload), { force: true });
    await db.upload.deleteMany({ where: { id: upload.id } });
    throw error;
  }
  try {
    const resource = await db.resource.create({
      data: {
        lectureId: upload.lectureId,
        kind: "VIDEO",
        label: path.parse(stored.originalName).name,
        position: await nextPosition({ lectureId: upload.lectureId }),
        fileId: stored.id,
        status: "PROCESSING",
        progress: 0,
      },
    });
    await enqueue("transcode-video", { resourceId: resource.id });
    await db.upload.update({ where: { id: upload.id }, data: { resourceId: resource.id } });
    return resource.id;
  } catch (error) {
    // e.g. the lecture was deleted at this very moment: do not leave the file behind
    await deleteStoredFiles([stored.id]);
    await db.upload.deleteMany({ where: { id: upload.id } });
    throw error;
  }
}

/**
 * Removes uploads nobody has touched for 48 hours, the records of finished uploads after an hour,
 * and partial files that belong to no upload. Returns how many abandoned uploads were removed.
 */
export async function cleanStaleUploads(now = Date.now()): Promise<number> {
  await db.upload.deleteMany({ where: { resourceId: { not: null }, updatedAt: { lt: new Date(now - FINISHED_KEPT_MS) } } });
  const stale = await db.upload.findMany({ where: { resourceId: null, updatedAt: { lt: new Date(now - STALE_MS) } } });
  for (const upload of stale) {
    await db.upload.delete({ where: { id: upload.id } });
    await fs.promises.rm(tmpPath(upload), { force: true });
  }
  const known = new Set((await db.upload.findMany({ where: { resourceId: null }, select: { tmpName: true } })).map((u) => u.tmpName));
  for (const entry of await fs.promises.readdir(paths.tmp).catch(() => [] as string[])) {
    if (!/^upload-[0-9a-f]{32}\.part$/.test(entry) || known.has(entry)) continue;
    const file = path.join(paths.tmp, entry);
    const stat = await fs.promises.stat(file).catch(() => null);
    if (stat && now - stat.mtimeMs > FINISHED_KEPT_MS) await fs.promises.rm(file, { force: true });
  }
  return stale.length;
}
