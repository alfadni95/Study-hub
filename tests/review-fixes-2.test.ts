import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { createSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { paths } from "@/lib/env";
import { adoptFile } from "@/lib/files";
import { housekeeping } from "@/lib/housekeeping";
import * as content from "@/lib/services/content";
import { InsufficientStorageError, appendChunk, createUpload, uploadStatus } from "@/lib/services/uploads";
import { transcodeVideo } from "@/lib/video";
import { POST as create } from "@/app/api/video-upload/route";
import { GET as status, PATCH as patch } from "@/app/api/video-upload/[id]/route";
import { makeCourse, makeUser } from "./helpers/factory";

const CLIP = fs.readFileSync(path.join(import.meta.dirname, "fixtures/clip-web.mp4"));
const origin = { origin: "http://localhost:3000" };

async function setup() {
  const admin = await makeUser("ADMIN");
  const course = await makeCourse();
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "L", published: true });
  return { admin, lecture, cookie: `sh_session=${await createSession(admin.id)}` };
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const send = (cookie: string, id: string, offset: number, bytes: Buffer) =>
  patch(
    new Request(`http://localhost:3000/api/video-upload/${id}`, {
      method: "PATCH",
      body: new Uint8Array(bytes),
      headers: { cookie, "upload-offset": String(offset), ...origin },
    }),
    ctx(id),
  );
const within = <T>(promise: Promise<T>, ms: number) =>
  Promise.race([promise, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`still waiting after ${ms} ms`)), ms))]);

describe("uploads when things go wrong", () => {
  test("a full disk fails the chunk with 507 instead of hanging, and the upload can continue afterwards", async () => {
    const s = await setup();
    const upload = await createUpload(s.admin, { lectureId: s.lecture.id, name: "a.mp4", size: CLIP.length });
    const tmp = path.join(paths.tmp, upload.tmpName);
    fs.rmSync(tmp);
    fs.symlinkSync("/dev/full", tmp); // every write to this "file" fails with "no space left on device"
    const res = await within(send(s.cookie, upload.id, 0, CLIP.subarray(0, 5000)), 5000);
    expect(res.status).toBe(507);
    fs.rmSync(tmp);
    fs.writeFileSync(tmp, "");
    const retry = await within(send(s.cookie, upload.id, 0, CLIP.subarray(0, 5000)), 5000);
    expect(retry.status).toBe(200);
    expect((await retry.json()).offset).toBe(5000);
  });

  test("an upload is refused up front when the disk cannot hold it and its compressed copy", async () => {
    const s = await setup();
    const input = { lectureId: s.lecture.id, name: "a.mp4", size: 1_000_000_000 };
    await expect(createUpload(s.admin, input, { freeBytes: async () => 1_500_000_000 })).rejects.toBeInstanceOf(InsufficientStorageError);
    await expect(createUpload(s.admin, input, { freeBytes: async () => 5_000_000_000 })).resolves.toBeTruthy();
  });

  test("a connection that goes silent mid-chunk is given up on; what arrived is kept and the upload is not blocked", async () => {
    const s = await setup();
    const upload = await createUpload(s.admin, { lectureId: s.lecture.id, name: "a.mp4", size: CLIP.length });
    async function* stalls() {
      yield new Uint8Array(CLIP.subarray(0, 3000));
      await new Promise(() => undefined); // nothing more ever arrives, and the connection never closes
    }
    const result = await within(appendChunk(s.admin, upload.id, 0, stalls(), { idleMs: 200 }), 5000);
    expect(result).toEqual({ offset: 3000, done: false });
    const next = await within(send(s.cookie, upload.id, 3000, CLIP.subarray(3000)), 5000);
    expect((await next.json()).done).toBe(true);
  });

  test("if the answer to the last chunk is lost, asking again says the upload is finished (no second upload needed)", async () => {
    const s = await setup();
    const started = await (
      await create(
        new Request("http://localhost:3000/api/video-upload", {
          method: "POST",
          body: JSON.stringify({ lectureId: s.lecture.id, name: "a.mp4", size: CLIP.length }),
          headers: { cookie: s.cookie, "content-type": "application/json", ...origin },
        }),
      )
    ).json();
    const last = await (await send(s.cookie, started.id, 0, CLIP)).json();
    expect(last.done).toBe(true);
    const asked = await status(new Request(`http://localhost:3000/api/video-upload/${started.id}`, { headers: { cookie: s.cookie } }), ctx(started.id));
    expect(asked.status).toBe(200);
    expect(await asked.json()).toEqual({ offset: CLIP.length, size: CLIP.length, done: true, resourceId: last.resourceId });
    const resent = await send(s.cookie, started.id, 0, CLIP);
    expect(await resent.json()).toEqual({ offset: CLIP.length, done: true, resourceId: last.resourceId });
    expect(await db.resource.count({ where: { lectureId: s.lecture.id } })).toBe(1);
  });

  test("a chunk is written at its own position, so the same bytes arriving twice cannot shift the file", async () => {
    const s = await setup();
    const upload = await createUpload(s.admin, { lectureId: s.lecture.id, name: "a.mp4", size: CLIP.length });
    await send(s.cookie, upload.id, 0, CLIP.subarray(0, 4000));
    // another process (an overlapping container during a redeploy) wrote the same first chunk again
    const tmp = path.join(paths.tmp, upload.tmpName);
    const fd = fs.openSync(tmp, "r+");
    fs.writeSync(fd, CLIP.subarray(0, 4000), 0, 4000, 0);
    fs.closeSync(fd);
    expect((await uploadStatus(s.admin, upload.id)).offset).toBe(4000);
    const done = await (await send(s.cookie, upload.id, 4000, CLIP.subarray(4000))).json();
    const resource = await db.resource.findUniqueOrThrow({ where: { id: done.resourceId }, include: { file: true } });
    expect(fs.readFileSync(path.join(paths.uploads, resource.file!.storedName))).toEqual(CLIP);
  });
});

describe("housekeeping for uploads", () => {
  test("removes partial files that belong to no upload, and finished-upload records, once they are an hour old", async () => {
    const s = await setup();
    const orphan = path.join(paths.tmp, "upload-" + "e".repeat(32) + ".part");
    const fresh = path.join(paths.tmp, "upload-" + "f".repeat(32) + ".part");
    fs.writeFileSync(orphan, "x");
    fs.writeFileSync(fresh, "x");
    const old = new Date(Date.now() - 2 * 3_600_000);
    fs.utimesSync(orphan, old, old);
    const live = await createUpload(s.admin, { lectureId: s.lecture.id, name: "live.mp4", size: CLIP.length });
    fs.utimesSync(path.join(paths.tmp, live.tmpName), old, old);
    const finished = await createUpload(s.admin, { lectureId: s.lecture.id, name: "done.mp4", size: CLIP.length });
    await send(s.cookie, finished.id, 0, CLIP);
    await db.$executeRaw`UPDATE Upload SET updatedAt = ${old} WHERE id = ${finished.id}`;

    await housekeeping(new Date("2026-11-26T00:00:00Z"));

    expect(fs.existsSync(orphan)).toBe(false);
    expect(fs.existsSync(fresh)).toBe(true);
    expect(fs.existsSync(path.join(paths.tmp, live.tmpName))).toBe(true);
    expect(await db.upload.findUnique({ where: { id: finished.id } })).toBeNull();
    expect(await db.upload.findUnique({ where: { id: live.id } })).not.toBeNull();
  });
});

describe("compression job after a restart", () => {
  async function videoResource() {
    const s = await setup();
    const tmp = path.join(paths.tmp, `t-${Math.random().toString(36).slice(2)}.part`);
    fs.copyFileSync(path.join(import.meta.dirname, "fixtures/clip-big.mkv"), tmp);
    const file = await adoptFile(tmp, "clip-big.mkv");
    const resource = await db.resource.create({
      data: { lectureId: s.lecture.id, kind: "VIDEO", label: "Recording", fileId: file.id, status: "PROCESSING", progress: 0 },
    });
    return { ...s, file, resource };
  }
  const storedCount = () => db.storedFile.count();

  test("running the job again after it already succeeded changes nothing", async () => {
    const { resource } = await videoResource();
    await transcodeVideo({ resourceId: resource.id });
    const first = await db.resource.findUniqueOrThrow({ where: { id: resource.id } });
    const files = await storedCount();
    await transcodeVideo({ resourceId: resource.id });
    const second = await db.resource.findUniqueOrThrow({ where: { id: resource.id } });
    expect([second.videoFileId, second.posterFileId, second.fileId]).toEqual([first.videoFileId, first.posterFileId, first.fileId]);
    expect(await storedCount()).toBe(files);
  }, 60_000);

  test("a job interrupted half-way and started again leaves one poster, not two", async () => {
    const { resource } = await videoResource();
    await expect(transcodeVideo({ resourceId: resource.id }, { timeoutMs: 1 })).rejects.toThrow(); // poster made, compression cut short
    const interrupted = await db.resource.findUniqueOrThrow({ where: { id: resource.id }, include: { posterFile: true } });
    expect(interrupted.posterFile).not.toBeNull();
    const firstPoster = path.join(paths.uploads, interrupted.posterFile!.storedName);
    await db.resource.update({ where: { id: resource.id }, data: { status: "PROCESSING" } }); // what a restart does to the job
    await transcodeVideo({ resourceId: resource.id });
    const after = await db.resource.findUniqueOrThrow({ where: { id: resource.id } });
    expect(after.status).toBe("READY");
    expect(after.posterFileId).not.toBe(interrupted.posterFileId);
    expect(fs.existsSync(firstPoster)).toBe(false);
    expect(await db.storedFile.findUnique({ where: { id: interrupted.posterFileId! } })).toBeNull();
  }, 60_000);
});
