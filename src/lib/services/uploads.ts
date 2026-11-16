import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";
import { z } from "zod";
import type { Upload, User } from "@/generated/prisma/client";
import { ForbiddenError } from "../auth";
import { db } from "../db";
import { env, paths } from "../env";
import { FileRejectedError, FileTooLargeError, VIDEO_EXTENSIONS, adoptFile, cleanName } from "../files";
import { enqueue } from "../jobs";
import { NotFoundError, canManage, nextPosition } from "./content";

// Resumable video upload (tus-style): create → send chunks at the offset the server reports.

type Actor = Pick<User, "id" | "role">;

export const CHUNK_SIZE = 8 * 1024 * 1024;
const STALE_MS = 48 * 3_600_000;

export class OffsetMismatchError extends Error {
  constructor(public offset: number) {
    super("The upload is at a different position.");
    this.name = "OffsetMismatchError";
  }
}

export const maxVideoBytes = () => Math.floor(env.MAX_VIDEO_UPLOAD_GB * 1024 ** 3);
const tmpPath = (upload: Pick<Upload, "tmpName">) => path.join(paths.tmp, upload.tmpName);

const createInput = z.object({
  lectureId: z.string().min(1),
  name: z.string().min(1).max(300),
  size: z.number().int().positive(),
});

export async function createUpload(actor: Actor, input: unknown): Promise<Upload> {
  const data = createInput.parse(input);
  const lecture = await db.lecture.findUnique({ where: { id: data.lectureId } });
  if (!lecture) throw new NotFoundError();
  if (!(await canManage(actor, lecture.courseId))) throw new ForbiddenError();
  const name = cleanName(data.name);
  if (!VIDEO_EXTENSIONS.includes(path.extname(name).slice(1).toLowerCase())) throw new FileRejectedError();
  if (data.size > maxVideoBytes()) throw new FileTooLargeError();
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

export async function uploadStatus(actor: Actor, id: string): Promise<{ offset: number; size: number }> {
  const upload = await ownUpload(actor, id);
  return { offset: await currentOffset(upload), size: Number(upload.size) };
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

export type ChunkResult = { offset: number; done: boolean; resourceId?: string };

/** Appends a chunk that must start exactly where the stored bytes end. */
export function appendChunk(actor: Actor, id: string, offset: number, body: Readable): Promise<ChunkResult> {
  return withLock(id, async () => {
    const upload = await ownUpload(actor, id);
    const lecture = await db.lecture.findUnique({ where: { id: upload.lectureId } });
    if (!lecture || !(await canManage(actor, lecture.courseId))) throw new ForbiddenError();

    const file = tmpPath(upload);
    const startAt = await currentOffset(upload);
    if (offset !== startAt) throw new OffsetMismatchError(startAt);

    const total = Number(upload.size);
    let written = startAt;
    let tooMuch = false;
    const out = fs.createWriteStream(file, { flags: "a" });
    try {
      for await (const chunk of body as AsyncIterable<Buffer>) {
        written += chunk.length;
        if (written > total) {
          tooMuch = true;
          break;
        }
        if (!out.write(chunk)) await new Promise<void>((resolve) => out.once("drain", () => resolve()));
      }
    } finally {
      await new Promise<void>((resolve) => out.end(() => resolve()));
    }
    if (tooMuch) {
      await fs.promises.truncate(file, startAt);
      throw new FileTooLargeError();
    }
    // A connection that drops mid-chunk leaves a partial chunk on disk; that is fine — the
    // client asks for the offset and continues from whatever arrived.
    const now = await currentOffset(upload);
    if (now < total) {
      await db.upload.update({ where: { id }, data: { updatedAt: new Date() } });
      return { offset: now, done: false };
    }
    return { offset: now, done: true, resourceId: await finish(upload) };
  });
}

async function finish(upload: Upload): Promise<string> {
  await db.upload.delete({ where: { id: upload.id } });
  let stored;
  try {
    stored = await adoptFile(tmpPath(upload), upload.originalName);
    if (stored.kind !== "video") throw new FileRejectedError();
  } catch (error) {
    await fs.promises.rm(tmpPath(upload), { force: true });
    throw error;
  }
  const resource = await db.resource.create({
    data: {
      lectureId: upload.lectureId,
      kind: "VIDEO",
      label: path.parse(stored.originalName).name,
      position: await nextPosition(upload.lectureId),
      fileId: stored.id,
      status: "PROCESSING",
      progress: 0,
    },
  });
  await enqueue("transcode-video", { resourceId: resource.id });
  return resource.id;
}

/** Removes uploads nobody has touched for 48 hours. Returns how many were removed. */
export async function cleanStaleUploads(now = Date.now()): Promise<number> {
  const stale = await db.upload.findMany({ where: { updatedAt: { lt: new Date(now - STALE_MS) } } });
  for (const upload of stale) {
    await db.upload.delete({ where: { id: upload.id } });
    await fs.promises.rm(tmpPath(upload), { force: true });
  }
  return stale.length;
}
