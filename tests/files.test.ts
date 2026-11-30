import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { describe, expect, test } from "vitest";
import { createSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { paths } from "@/lib/env";
import { FileRejectedError, FileTooLargeError, parseRange, sniffKind, storeUpload } from "@/lib/files";
import * as content from "@/lib/services/content";
import { GET as serveFile } from "@/app/api/files/[id]/route";
import { POST as upload } from "@/app/api/upload/route";
import { makeCourse, makeUser } from "./helpers/factory";

const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
const ELF = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const EXE = Buffer.from("MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00", "latin1");
const ZIP = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), Buffer.alloc(40)]);
const OLE = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(24)]);
const MP3_ID3 = Buffer.concat([Buffer.from("ID3\x04\x00", "latin1"), Buffer.alloc(24)]);
const MP3_FRAME = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(24)]);
const M4A = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from("ftypM4A "), Buffer.alloc(20)]);
const WAV = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVEfmt "), Buffer.alloc(12)]);
const OGG = Buffer.concat([Buffer.from("OggS"), Buffer.alloc(24)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(24)]);

describe("sniffKind: extension and content must agree", () => {
  test.each([
    ["slides.pdf", PDF, "pdf", "application/pdf"],
    ["Slides.PDF", PDF, "pdf", "application/pdf"],
    ["deck.pptx", ZIP, "pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
    ["deck.ppt", OLE, "ppt", "application/vnd.ms-powerpoint"],
    ["rec.mp3", MP3_ID3, "mp3", "audio/mpeg"],
    ["rec.mp3", MP3_FRAME, "mp3", "audio/mpeg"],
    ["rec.m4a", M4A, "m4a", "audio/mp4"],
    ["rec.wav", WAV, "wav", "audio/wav"],
    ["rec.ogg", OGG, "ogg", "audio/ogg"],
    ["photo.png", PNG, "image", "image/png"],
    ["photo.jpg", JPG, "image", "image/jpeg"],
    ["photo.jpeg", JPG, "image", "image/jpeg"],
  ])("%s is accepted", (name, bytes, kind, mime) => {
    expect(sniffKind(bytes, name)).toEqual({ kind, mime });
  });

  test.each([
    ["an ELF binary renamed to .pdf", "tool.pdf", ELF],
    ["a Windows EXE renamed to .pdf", "tool.pdf", EXE],
    ["a PDF renamed to .mp3", "slides.mp3", PDF],
    ["a zip renamed to .pdf", "x.pdf", ZIP],
    ["a real PDF with an unknown extension", "slides.exe", PDF],
    ["a file with no extension", "slides", PDF],
    ["an html file", "page.html", Buffer.from("<html><script>alert(1)</script>")],
    ["an svg image", "pic.svg", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")],
    ["an empty file", "empty.pdf", Buffer.alloc(0)],
  ])("%s is rejected", (_label, name, bytes) => {
    expect(sniffKind(bytes, name)).toBeNull();
  });
});

describe("parseRange", () => {
  test("no header means the whole file", () => expect(parseRange(null, 1000)).toBeNull());
  test("bytes=0-99", () => expect(parseRange("bytes=0-99", 1000)).toEqual({ start: 0, end: 99 }));
  test("bytes=500- runs to the end", () => expect(parseRange("bytes=500-", 1000)).toEqual({ start: 500, end: 999 }));
  test("bytes=-100 is the last 100 bytes", () => expect(parseRange("bytes=-100", 1000)).toEqual({ start: 900, end: 999 }));
  test("an end past the file is clamped", () => expect(parseRange("bytes=900-5000", 1000)).toEqual({ start: 900, end: 999 }));
  test("a start past the file is invalid", () => expect(parseRange("bytes=2000-", 1000)).toBe("invalid"));
  test("end before start is invalid", () => expect(parseRange("bytes=50-10", 1000)).toBe("invalid"));
  test("garbage is invalid", () => expect(parseRange("bytes=abc", 1000)).toBe("invalid"));
  test("several ranges are not supported, the whole file is sent", () => expect(parseRange("bytes=0-1,5-6", 1000)).toBeNull());
});

describe("storeUpload", () => {
  const tmpFiles = () => fs.readdirSync(paths.tmp);

  test("stores the file under a random name, not the original one", async () => {
    const stored = await storeUpload(Readable.from([PDF]), "../../etc/Lecture 1.pdf");
    expect(stored.originalName).toBe("Lecture 1.pdf");
    expect(stored.storedName).toMatch(/^[0-9a-f]{32}$/);
    expect(Number(stored.size)).toBe(PDF.length);
    expect(fs.readFileSync(path.join(paths.uploads, stored.storedName))).toEqual(PDF);
    expect(tmpFiles()).toEqual([]);
  });

  test("a disguised file is rejected and nothing is left behind", async () => {
    const before = fs.readdirSync(paths.uploads).length;
    await expect(storeUpload(Readable.from([ELF]), "tool.pdf")).rejects.toBeInstanceOf(FileRejectedError);
    expect(tmpFiles()).toEqual([]);
    expect(fs.readdirSync(paths.uploads)).toHaveLength(before);
  });

  test("a file over the limit is rejected and nothing is left behind", async () => {
    const big = Readable.from([PDF, Buffer.alloc(600_000), Buffer.alloc(600_000)]);
    await expect(storeUpload(big, "big.pdf", { maxBytes: 1_000_000 })).rejects.toBeInstanceOf(FileTooLargeError);
    expect(tmpFiles()).toEqual([]);
  });
});

// ---- route handlers ----

async function setup() {
  const admin = await makeUser("ADMIN");
  const student = await makeUser();
  const course = await makeCourse();
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "L1", published: true });
  const cookie = async (userId: string) => `sh_session=${await createSession(userId)}`;
  return { admin, student, course, lecture, adminCookie: await cookie(admin.id), studentCookie: await cookie(student.id) };
}

function uploadRequest(lectureId: string, name: string, bytes: Buffer, headers: Record<string, string>) {
  const body = new FormData();
  body.append("file", new File([new Uint8Array(bytes)], name));
  return new Request(`http://localhost:3000/api/upload?lectureId=${lectureId}`, { method: "POST", body, headers });
}
const origin = { origin: "http://localhost:3000" };
const get = (id: string, headers: Record<string, string> = {}, query = "") =>
  serveFile(new Request(`http://localhost:3000/api/files/${id}${query}`, { headers }), { params: Promise.resolve({ id }) });

describe("POST /api/upload", () => {
  test("staff upload creates a DOCUMENT resource for a PDF and an AUDIO resource for an mp3", async () => {
    const s = await setup();
    expect((await upload(uploadRequest(s.lecture.id, "week1.pdf", PDF, { cookie: s.adminCookie, ...origin }))).status).toBe(200);
    expect((await upload(uploadRequest(s.lecture.id, "week1.mp3", MP3_ID3, { cookie: s.adminCookie, ...origin }))).status).toBe(200);
    const rows = await db.resource.findMany({ where: { lectureId: s.lecture.id }, orderBy: { position: "asc" } });
    expect(rows.map((r) => [r.kind, r.label, r.status])).toEqual([
      ["DOCUMENT", "week1", "READY"],
      ["AUDIO", "week1", "READY"],
    ]);
  });

  test("a PowerPoint is stored as PROCESSING and a conversion job is queued", async () => {
    const s = await setup();
    expect((await upload(uploadRequest(s.lecture.id, "deck.pptx", ZIP, { cookie: s.adminCookie, ...origin }))).status).toBe(200);
    const resource = await db.resource.findFirstOrThrow({ where: { lectureId: s.lecture.id } });
    expect(resource.status).toBe("PROCESSING");
    const job = await db.job.findFirstOrThrow({ where: { type: "convert-pptx", payload: { contains: resource.id } } });
    expect(job.status).toBe("QUEUED");
  });

  test("without a session → 401", async () => {
    const s = await setup();
    expect((await upload(uploadRequest(s.lecture.id, "a.pdf", PDF, origin))).status).toBe(401);
  });
  test("a student → 403", async () => {
    const s = await setup();
    expect((await upload(uploadRequest(s.lecture.id, "a.pdf", PDF, { cookie: s.studentCookie, ...origin }))).status).toBe(403);
  });
  test("an instructor of another course → 403", async () => {
    const s = await setup();
    const outsider = await makeUser("INSTRUCTOR");
    const cookie = `sh_session=${await createSession(outsider.id)}`;
    expect((await upload(uploadRequest(s.lecture.id, "a.pdf", PDF, { cookie, ...origin }))).status).toBe(403);
  });
  test("a request from another origin → 403", async () => {
    const s = await setup();
    const res = await upload(uploadRequest(s.lecture.id, "a.pdf", PDF, { cookie: s.adminCookie, origin: "https://evil.example" }));
    expect(res.status).toBe(403);
  });
  test("a disguised file → 415 and no resource", async () => {
    const s = await setup();
    expect((await upload(uploadRequest(s.lecture.id, "tool.pdf", ELF, { cookie: s.adminCookie, ...origin }))).status).toBe(415);
    expect(await db.resource.count({ where: { lectureId: s.lecture.id } })).toBe(0);
  });
  test("an unknown lecture → 404", async () => {
    const s = await setup();
    expect((await upload(uploadRequest("nope", "a.pdf", PDF, { cookie: s.adminCookie, ...origin }))).status).toBe(404);
  });
});

describe("GET /api/files/[id]", () => {
  async function withFile(published = true) {
    const s = await setup();
    if (!published) await db.lecture.update({ where: { id: s.lecture.id }, data: { published: false } });
    await upload(uploadRequest(s.lecture.id, "week 1 ملف.pdf", PDF, { cookie: s.adminCookie, ...origin }));
    const resource = await db.resource.findFirstOrThrow({ where: { lectureId: s.lecture.id } });
    return { ...s, fileId: resource.fileId! };
  }

  test("without a session → 401", async () => {
    const s = await withFile();
    expect((await get(s.fileId)).status).toBe(401);
  });

  test("a deactivated user's session → 401", async () => {
    const s = await withFile();
    await db.user.update({ where: { id: s.student.id }, data: { active: false } });
    expect((await get(s.fileId, { cookie: s.studentCookie })).status).toBe(401);
  });

  test("a student gets the whole file with the right headers", async () => {
    const s = await withFile();
    const res = await get(s.fileId, { cookie: s.studentCookie });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("accept-ranges")).toBe("bytes");
    expect(res.headers.get("content-length")).toBe(String(PDF.length));
    expect(res.headers.get("cache-control")).toContain("private");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await res.arrayBuffer())).toEqual(PDF);
  });

  test("a file the browser already has is confirmed with 304 after the login check, never served from cache blindly", async () => {
    const s = await withFile();
    const first = await get(s.fileId, { cookie: s.studentCookie });
    expect(first.headers.get("cache-control")).toBe("private, no-cache");
    const etag = first.headers.get("etag");
    expect(etag).toBe(`"${s.fileId}"`);
    const again = await get(s.fileId, { cookie: s.studentCookie, "if-none-match": etag! });
    expect(again.status).toBe(304);
    expect((await again.arrayBuffer()).byteLength).toBe(0);
    expect((await get(s.fileId, { "if-none-match": etag! })).status).toBe(401);
    expect((await get(s.fileId, { cookie: s.studentCookie, "if-none-match": '"other"' })).status).toBe(200);
  });

  test("Range: bytes=0-9 → 206 with exactly 10 bytes", async () => {
    const s = await withFile();
    const res = await get(s.fileId, { cookie: s.studentCookie, range: "bytes=0-9" });
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe(`bytes 0-9/${PDF.length}`);
    expect(res.headers.get("content-length")).toBe("10");
    expect(Buffer.from(await res.arrayBuffer())).toEqual(PDF.subarray(0, 10));
  });

  test("an unsatisfiable range → 416", async () => {
    const s = await withFile();
    const res = await get(s.fileId, { cookie: s.studentCookie, range: "bytes=99999-" });
    expect(res.status).toBe(416);
    expect(res.headers.get("content-range")).toBe(`bytes */${PDF.length}`);
  });

  test("?download=1 sends the original name as an attachment", async () => {
    const s = await withFile();
    const res = await get(s.fileId, { cookie: s.studentCookie }, "?download=1");
    const disposition = res.headers.get("content-disposition")!;
    expect(disposition).toMatch(/^attachment;/);
    expect(disposition).toContain(encodeURIComponent("week 1 ملف.pdf"));
  });

  test("a file of an unpublished lecture → 404 for a student, 200 for staff", async () => {
    const s = await withFile(false);
    expect((await get(s.fileId, { cookie: s.studentCookie })).status).toBe(404);
    expect((await get(s.fileId, { cookie: s.adminCookie })).status).toBe(200);
  });

  test("an unknown id, or a path-like id → 404", async () => {
    const s = await withFile();
    expect((await get("does-not-exist", { cookie: s.studentCookie })).status).toBe(404);
    expect((await get("../db.sqlite", { cookie: s.studentCookie })).status).toBe(404);
  });

  test("a stored file that belongs to nothing is not served to students", async () => {
    const s = await withFile();
    const orphan = await storeUpload(Readable.from([PDF]), "orphan.pdf");
    expect((await get(orphan.id, { cookie: s.studentCookie })).status).toBe(404);
  });
});

describe("deleting", () => {
  test("deleting a resource removes its file from disk", async () => {
    const s = await setup();
    await upload(uploadRequest(s.lecture.id, "a.pdf", PDF, { cookie: s.adminCookie, ...origin }));
    const resource = await db.resource.findFirstOrThrow({ where: { lectureId: s.lecture.id }, include: { file: true } });
    const onDisk = path.join(paths.uploads, resource.file!.storedName);
    expect(fs.existsSync(onDisk)).toBe(true);
    await content.deleteResource(s.admin, resource.id);
    expect(fs.existsSync(onDisk)).toBe(false);
    expect(await db.storedFile.findUnique({ where: { id: resource.fileId! } })).toBeNull();
  });

  test("deleting a lecture removes the files of its resources", async () => {
    const s = await setup();
    await upload(uploadRequest(s.lecture.id, "a.pdf", PDF, { cookie: s.adminCookie, ...origin }));
    const resource = await db.resource.findFirstOrThrow({ where: { lectureId: s.lecture.id }, include: { file: true } });
    await content.deleteLecture(s.admin, s.lecture.id);
    expect(fs.existsSync(path.join(paths.uploads, resource.file!.storedName))).toBe(false);
  });
});
