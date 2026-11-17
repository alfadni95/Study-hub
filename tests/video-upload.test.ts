import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { createSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { paths } from "@/lib/env";
import { cleanTmp, sniffKind } from "@/lib/files";
import * as content from "@/lib/services/content";
import { cleanStaleUploads } from "@/lib/services/uploads";
import { POST as create } from "@/app/api/video-upload/route";
import { DELETE as cancel, GET as status, PATCH as patch } from "@/app/api/video-upload/[id]/route";
import { makeCourse, makeUser } from "./helpers/factory";

const CLIP = fs.readFileSync(path.join(import.meta.dirname, "fixtures/clip-web.mp4"));
const origin = { origin: "http://localhost:3000" };
const cookieFor = async (userId: string) => `sh_session=${await createSession(userId)}`;

async function setup() {
  const admin = await makeUser("ADMIN");
  const course = await makeCourse();
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "L", published: true });
  return { admin, course, lecture, cookie: await cookieFor(admin.id) };
}
const start = (cookie: string | null, body: object, headers: Record<string, string> = origin) =>
  create(
    new Request("http://localhost:3000/api/video-upload", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...headers },
    }),
  );
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const send = (cookie: string, id: string, offset: number, bytes: Buffer, headers: Record<string, string> = origin) =>
  patch(
    new Request(`http://localhost:3000/api/video-upload/${id}`, {
      method: "PATCH",
      body: new Uint8Array(bytes),
      headers: { cookie, "upload-offset": String(offset), "content-type": "application/offset+octet-stream", ...headers },
    }),
    ctx(id),
  );
const tmpFileOf = async (id: string) => path.join(paths.tmp, (await db.upload.findUniqueOrThrow({ where: { id } })).tmpName);
const offsetOf = async (cookie: string, id: string) =>
  (await (await status(new Request(`http://localhost:3000/api/video-upload/${id}`, { headers: { cookie } }), ctx(id))).json()).offset;

describe("video types", () => {
  test("mp4, mov, mkv and webm are recognised as video by content", () => {
    const ftyp = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from("ftypisom"), Buffer.alloc(20)]);
    const ebml = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(28)]);
    expect(sniffKind(ftyp, "a.mp4")).toEqual({ kind: "video", mime: "video/mp4" });
    expect(sniffKind(ftyp, "a.mov")).toEqual({ kind: "video", mime: "video/quicktime" });
    expect(sniffKind(ebml, "a.mkv")).toEqual({ kind: "video", mime: "video/x-matroska" });
    expect(sniffKind(ebml, "a.webm")).toEqual({ kind: "video", mime: "video/webm" });
    expect(sniffKind(Buffer.from("%PDF-1.7"), "a.mp4")).toBeNull();
    expect(sniffKind(ebml, "a.mp4")).toBeNull();
  });
});

describe("starting an upload", () => {
  test("staff of the course can start one; the answer carries an id and a chunk size", async () => {
    const s = await setup();
    const res = await start(s.cookie, { lectureId: s.lecture.id, name: "lec1.mp4", size: CLIP.length });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.offset).toBe(0);
    expect(body.chunkSize).toBeGreaterThan(1_000_000);
    expect(typeof body.id).toBe("string");
  });

  test("anonymous → 401, student → 403, instructor of another course → 403, other origin → 403", async () => {
    const s = await setup();
    const body = { lectureId: s.lecture.id, name: "lec1.mp4", size: 1000 };
    expect((await start(null, body)).status).toBe(401);
    expect((await start(await cookieFor((await makeUser()).id), body)).status).toBe(403);
    expect((await start(await cookieFor((await makeUser("INSTRUCTOR")).id), body)).status).toBe(403);
    expect((await start(s.cookie, body, { origin: "https://evil.example" })).status).toBe(403);
  });

  test("a file larger than MAX_VIDEO_UPLOAD_GB (4 GB) → 413; a non-video name → 415; nonsense sizes → 400", async () => {
    const s = await setup();
    expect((await start(s.cookie, { lectureId: s.lecture.id, name: "big.mp4", size: 4 * 1024 ** 3 + 1 })).status).toBe(413);
    expect((await start(s.cookie, { lectureId: s.lecture.id, name: "big.mp4", size: 4 * 1024 ** 3 })).status).toBe(201);
    expect((await start(s.cookie, { lectureId: s.lecture.id, name: "notes.pdf", size: 1000 })).status).toBe(415);
    expect((await start(s.cookie, { lectureId: s.lecture.id, name: "a.mp4", size: 0 })).status).toBe(400);
    expect((await start(s.cookie, { lectureId: s.lecture.id, name: "a.mp4", size: -5 })).status).toBe(400);
    expect((await start(s.cookie, { lectureId: "nope", name: "a.mp4", size: 10 })).status).toBe(404);
  });
});

describe("sending chunks", () => {
  test("chunks sent in order complete the upload: a VIDEO resource appears and a compression job is queued", async () => {
    const s = await setup();
    const { id } = await (await start(s.cookie, { lectureId: s.lecture.id, name: "Week 1 recording.mp4", size: CLIP.length })).json();
    const tmpFile = await tmpFileOf(id);
    const half = Math.floor(CLIP.length / 2);
    const first = await send(s.cookie, id, 0, CLIP.subarray(0, half));
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ offset: half, done: false });
    const second = await (await send(s.cookie, id, half, CLIP.subarray(half))).json();
    expect(second.offset).toBe(CLIP.length);
    expect(second.done).toBe(true);

    const resource = await db.resource.findUniqueOrThrow({ where: { id: second.resourceId }, include: { file: true } });
    expect([resource.kind, resource.label, resource.status]).toEqual(["VIDEO", "Week 1 recording", "PROCESSING"]);
    expect(resource.file?.mime).toBe("video/mp4");
    expect(Number(resource.file?.size)).toBe(CLIP.length);
    expect(fs.readFileSync(path.join(paths.uploads, resource.file!.storedName))).toEqual(CLIP);
    expect(await db.job.count({ where: { type: "transcode-video", payload: { contains: resource.id } } })).toBe(1);
    // the record stays for a while, marked finished, in case the client missed this answer
    expect((await db.upload.findUnique({ where: { id } }))?.resourceId).toBe(second.resourceId);
    expect(fs.existsSync(tmpFile)).toBe(false);
  });

  test("after a dropped connection the client asks for the offset and continues from there", async () => {
    const s = await setup();
    const { id } = await (await start(s.cookie, { lectureId: s.lecture.id, name: "a.mp4", size: CLIP.length })).json();
    await send(s.cookie, id, 0, CLIP.subarray(0, 5000));
    // the client believes it also sent the next chunk, but the connection died: the server never got it
    const wrong = await send(s.cookie, id, 12000, CLIP.subarray(12000, 20000));
    expect(wrong.status).toBe(409);
    expect((await wrong.json()).offset).toBe(5000);
    expect(await offsetOf(s.cookie, id)).toBe(5000);
    const rest = await (await send(s.cookie, id, 5000, CLIP.subarray(5000))).json();
    expect(rest.done).toBe(true);
    const resource = await db.resource.findUniqueOrThrow({ where: { id: rest.resourceId }, include: { file: true } });
    expect(fs.readFileSync(path.join(paths.uploads, resource.file!.storedName))).toEqual(CLIP);
  });

  test("a repeated chunk (retry after a lost answer) is refused with the real offset and does not corrupt the file", async () => {
    const s = await setup();
    const { id } = await (await start(s.cookie, { lectureId: s.lecture.id, name: "a.mp4", size: CLIP.length })).json();
    await send(s.cookie, id, 0, CLIP.subarray(0, 5000));
    const again = await send(s.cookie, id, 0, CLIP.subarray(0, 5000));
    expect(again.status).toBe(409);
    expect((await again.json()).offset).toBe(5000);
  });

  test("two copies of the same chunk arriving together: only one is written", async () => {
    const s = await setup();
    const { id } = await (await start(s.cookie, { lectureId: s.lecture.id, name: "a.mp4", size: CLIP.length })).json();
    const results = await Promise.all([send(s.cookie, id, 0, CLIP.subarray(0, 5000)), send(s.cookie, id, 0, CLIP.subarray(0, 5000))]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await offsetOf(s.cookie, id)).toBe(5000);
  });

  test("more bytes than announced are refused and the upload keeps its previous offset", async () => {
    const s = await setup();
    const { id } = await (await start(s.cookie, { lectureId: s.lecture.id, name: "a.mp4", size: 6000 })).json();
    await send(s.cookie, id, 0, CLIP.subarray(0, 5000));
    expect((await send(s.cookie, id, 5000, CLIP.subarray(5000, 9000))).status).toBe(413);
    expect(await offsetOf(s.cookie, id)).toBe(5000);
  });

  test("a finished file that is not really a video is rejected and removed", async () => {
    const s = await setup();
    const fake = Buffer.concat([Buffer.from("MZ this is a program"), Buffer.alloc(500)]);
    const { id } = await (await start(s.cookie, { lectureId: s.lecture.id, name: "movie.mp4", size: fake.length })).json();
    const tmpFile = await tmpFileOf(id);
    expect((await send(s.cookie, id, 0, fake)).status).toBe(415);
    expect(await db.resource.count({ where: { lectureId: s.lecture.id } })).toBe(0);
    expect(fs.existsSync(tmpFile)).toBe(false);
    expect(await db.upload.findUnique({ where: { id } })).toBeNull();
  });

  test("another user cannot see, continue or cancel someone's upload", async () => {
    const s = await setup();
    const { id } = await (await start(s.cookie, { lectureId: s.lecture.id, name: "a.mp4", size: CLIP.length })).json();
    const tmpFile = await tmpFileOf(id);
    const other = await cookieFor((await makeUser("INSTRUCTOR")).id);
    expect((await status(new Request(`http://localhost:3000/api/video-upload/${id}`, { headers: { cookie: other } }), ctx(id))).status).toBe(404);
    expect((await send(other, id, 0, CLIP.subarray(0, 100))).status).toBe(404);
    const del = (cookie: string) =>
      cancel(new Request(`http://localhost:3000/api/video-upload/${id}`, { method: "DELETE", headers: { cookie, ...origin } }), ctx(id));
    expect((await del(other)).status).toBe(404);
    expect((await del(s.cookie)).status).toBe(200);
    expect(fs.existsSync(tmpFile)).toBe(false);
  });

  test("a chunk without an Upload-Offset header is a bad request", async () => {
    const s = await setup();
    const { id } = await (await start(s.cookie, { lectureId: s.lecture.id, name: "a.mp4", size: CLIP.length })).json();
    const res = await patch(
      new Request(`http://localhost:3000/api/video-upload/${id}`, { method: "PATCH", body: new Uint8Array(CLIP.subarray(0, 10)), headers: { cookie: s.cookie, ...origin } }),
      ctx(id),
    );
    expect(res.status).toBe(400);
    expect(await offsetOf(s.cookie, id)).toBe(0);
  });

  test("a chunk from another origin, or without a session, is refused", async () => {
    const s = await setup();
    const { id } = await (await start(s.cookie, { lectureId: s.lecture.id, name: "a.mp4", size: CLIP.length })).json();
    expect((await send(s.cookie, id, 0, CLIP.subarray(0, 100), { origin: "https://evil.example" })).status).toBe(403);
    expect((await send("", id, 0, CLIP.subarray(0, 100))).status).toBe(401);
  });
});

describe("housekeeping", () => {
  test("uploads untouched for 48 hours are removed; newer ones stay", async () => {
    const s = await setup();
    const old = await (await start(s.cookie, { lectureId: s.lecture.id, name: "old.mp4", size: CLIP.length })).json();
    const fresh = await (await start(s.cookie, { lectureId: s.lecture.id, name: "new.mp4", size: CLIP.length })).json();
    await send(s.cookie, old.id, 0, CLIP.subarray(0, 100));
    const [oldFile, freshFile] = [await tmpFileOf(old.id), await tmpFileOf(fresh.id)];
    await db.$executeRaw`UPDATE Upload SET updatedAt = ${new Date(Date.now() - 49 * 3_600_000)} WHERE id = ${old.id}`;
    expect(await cleanStaleUploads()).toBe(1);
    expect([fs.existsSync(oldFile), fs.existsSync(freshFile)]).toEqual([false, true]);
    expect(await db.upload.findUnique({ where: { id: old.id } })).toBeNull();
    expect(await db.upload.findUnique({ where: { id: fresh.id } })).not.toBeNull();
  });

  test("the start-up clean keeps the files of uploads that can still be resumed", async () => {
    const s = await setup();
    const { id } = await (await start(s.cookie, { lectureId: s.lecture.id, name: "a.mp4", size: CLIP.length })).json();
    await send(s.cookie, id, 0, CLIP.subarray(0, 100));
    fs.writeFileSync(path.join(paths.tmp, "leftover.part"), "x");
    await cleanTmp();
    expect(await offsetOf(s.cookie, id)).toBe(100);
    expect(fs.existsSync(path.join(paths.tmp, "leftover.part"))).toBe(false);
  });
});
