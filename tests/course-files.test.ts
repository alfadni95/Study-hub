import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { ForbiddenError, createSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { paths } from "@/lib/env";
import * as content from "@/lib/services/content";
import { addNote } from "@/lib/services/notes";
import { saveDocumentPage, saveMediaProgress } from "@/lib/services/study";
import { GET as serveFile } from "@/app/api/files/[id]/route";
import { POST as upload } from "@/app/api/upload/route";
import { makeCourse, makeUser } from "./helpers/factory";

// Course files: documents and links that belong to a whole course instead of one lecture
// (docs/superpowers/specs/2026-11-22-course-files-design.md).

const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
const ZIP = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), Buffer.alloc(40)]);
const MP3_ID3 = Buffer.concat([Buffer.from("ID3\x04\x00", "latin1"), Buffer.alloc(24)]);
const origin = { origin: "http://localhost:3000" };
const cookieFor = async (userId: string) => `sh_session=${await createSession(userId)}`;

async function setup() {
  const admin = await makeUser("ADMIN");
  const student = await makeUser();
  const course = await makeCourse();
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "L1", published: true });
  return { admin, student, course, lecture, adminCookie: await cookieFor(admin.id), studentCookie: await cookieFor(student.id) };
}

function uploadTo(query: string, name: string, bytes: Buffer, headers: Record<string, string>) {
  const body = new FormData();
  body.append("file", new File([new Uint8Array(bytes)], name));
  return upload(new Request(`http://localhost:3000/api/upload?${query}`, { method: "POST", body, headers }));
}
const get = (id: string, headers: Record<string, string> = {}) =>
  serveFile(new Request(`http://localhost:3000/api/files/${id}`, { headers }), { params: Promise.resolve({ id }) });

async function courseFile(s: Awaited<ReturnType<typeof setup>>, name = "book.pdf", bytes = PDF) {
  expect((await uploadTo(`courseId=${s.course.id}`, name, bytes, { cookie: s.adminCookie, ...origin })).status).toBe(200);
  return db.resource.findFirstOrThrow({ where: { courseId: s.course.id }, orderBy: { createdAt: "desc" }, include: { file: true } });
}

describe("uploading course files", () => {
  test("staff upload a PDF to a course: a DOCUMENT with courseId, no lectureId, READY, optimize-pdf queued", async () => {
    const s = await setup();
    const resource = await courseFile(s);
    expect([resource.kind, resource.label, resource.status, resource.lectureId]).toEqual(["DOCUMENT", "book", "READY", null]);
    expect(resource.pdfFileId).toBe(resource.fileId);
    expect(await db.job.count({ where: { type: "optimize-pdf", payload: { contains: resource.id } } })).toBe(1);
    expect(await db.resource.count({ where: { lectureId: s.lecture.id } })).toBe(0);
  });

  test("a PowerPoint course file is PROCESSING with a convert-pptx job", async () => {
    const s = await setup();
    const resource = await courseFile(s, "summary.pptx", ZIP);
    expect(resource.status).toBe("PROCESSING");
    expect(await db.job.count({ where: { type: "convert-pptx", payload: { contains: resource.id } } })).toBe(1);
  });

  test("audio for a course → 415, no resource, nothing in uploads", async () => {
    const s = await setup();
    const before = fs.readdirSync(paths.uploads).length;
    expect((await uploadTo(`courseId=${s.course.id}`, "talk.mp3", MP3_ID3, { cookie: s.adminCookie, ...origin })).status).toBe(415);
    expect(await db.resource.count({ where: { courseId: s.course.id } })).toBe(0);
    expect(fs.readdirSync(paths.uploads).length).toBe(before);
  });

  test("a student → 403; another course's instructor → 403; the course's instructor → 200", async () => {
    const s = await setup();
    const teacher = await makeUser("INSTRUCTOR");
    const outsider = await makeUser("INSTRUCTOR");
    await db.courseInstructor.create({ data: { courseId: s.course.id, userId: teacher.id } });
    const send = async (cookie: string) => (await uploadTo(`courseId=${s.course.id}`, "a.pdf", PDF, { cookie, ...origin })).status;
    expect(await send(s.studentCookie)).toBe(403);
    expect(await send(await cookieFor(outsider.id))).toBe(403);
    expect(await send(await cookieFor(teacher.id))).toBe(200);
  });

  test("two targets or none → 400; unknown course → 404", async () => {
    const s = await setup();
    const headers = { cookie: s.adminCookie, ...origin };
    expect((await uploadTo(`courseId=${s.course.id}&lectureId=${s.lecture.id}`, "a.pdf", PDF, headers)).status).toBe(400);
    expect((await uploadTo("", "a.pdf", PDF, headers)).status).toBe(400);
    expect((await uploadTo("courseId=nope", "a.pdf", PDF, headers)).status).toBe(404);
    expect(await db.resource.count({ where: { OR: [{ courseId: s.course.id }, { lectureId: s.lecture.id }] } })).toBe(0);
  });
});

describe("reading course files", () => {
  test("a logged-in student reads a course file (200); no session → 401", async () => {
    const s = await setup();
    const resource = await courseFile(s);
    expect((await get(resource.fileId!, { cookie: s.studentCookie })).status).toBe(200);
    expect((await get(resource.fileId!)).status).toBe(401);
  });

  test("a student's page in a course file is saved (DocumentPosition page 5)", async () => {
    const s = await setup();
    const resource = await courseFile(s);
    await saveDocumentPage(s.student, resource.id, 5);
    const saved = await db.documentPosition.findUniqueOrThrow({ where: { userId_resourceId: { userId: s.student.id, resourceId: resource.id } } });
    expect(saved.page).toBe(5);
  });

  test("listCourseFiles returns the course's files in their order, and no lecture files", async () => {
    const s = await setup();
    await uploadTo(`lectureId=${s.lecture.id}`, "slides.pdf", PDF, { cookie: s.adminCookie, ...origin });
    await courseFile(s, "first.pdf");
    await content.addCourseLink(s.admin, s.course.id, { label: "Notebook", url: "https://example.com/nb" });
    expect((await content.listCourseFiles(s.course.id)).map((r) => [r.kind, r.label])).toEqual([
      ["DOCUMENT", "first"],
      ["LINK", "Notebook"],
    ]);
  });
});

describe("managing course files", () => {
  test("addCourseLink: staff add a LINK with courseId; a student → ForbiddenError", async () => {
    const s = await setup();
    const link = await content.addCourseLink(s.admin, s.course.id, { label: "Notebook", url: "https://example.com/nb" });
    expect([link.kind, link.courseId, link.lectureId, link.url]).toEqual(["LINK", s.course.id, null, "https://example.com/nb"]);
    await expect(content.addCourseLink(s.student, s.course.id, { label: "x", url: "https://example.com" })).rejects.toThrow(ForbiddenError);
  });

  test("reorderResources with the course owner swaps two course files; with a lecture owner it leaves them", async () => {
    const s = await setup();
    const a = await content.addCourseLink(s.admin, s.course.id, { label: "A", url: "https://example.com/a" });
    const b = await content.addCourseLink(s.admin, s.course.id, { label: "B", url: "https://example.com/b" });
    const order = async () => (await content.listCourseFiles(s.course.id)).map((r) => r.label);
    await content.reorderResources(s.admin, { lectureId: s.lecture.id }, [b.id, a.id]);
    expect(await order()).toEqual(["A", "B"]);
    await content.reorderResources(s.admin, { courseId: s.course.id }, [b.id, a.id]);
    expect(await order()).toEqual(["B", "A"]);
    await expect(content.reorderResources(s.student, { courseId: s.course.id }, [a.id, b.id])).rejects.toThrow(ForbiddenError);
  });

  test("deleteResource: a student → ForbiddenError; staff delete removes the file from disk", async () => {
    const s = await setup();
    const resource = await courseFile(s);
    const onDisk = path.join(paths.uploads, resource.file!.storedName);
    await expect(content.deleteResource(s.student, resource.id)).rejects.toThrow(ForbiddenError);
    expect(fs.existsSync(onDisk)).toBe(true);
    await content.deleteResource(s.admin, resource.id);
    expect(fs.existsSync(onDisk)).toBe(false);
    expect(await db.resource.findUnique({ where: { id: resource.id } })).toBeNull();
  });

  test("deleting the course removes its course files from disk", async () => {
    const s = await setup();
    const resource = await courseFile(s);
    await content.deleteCourse(s.admin, s.course.id);
    expect(fs.existsSync(path.join(paths.uploads, resource.file!.storedName))).toBe(false);
    expect(await db.storedFile.findUnique({ where: { id: resource.fileId! } })).toBeNull();
  });
});

describe("lecture-only actions refuse a course file", () => {
  test("saveMediaProgress and addNote with a course file's id → NotFoundError", async () => {
    const s = await setup();
    const resource = await courseFile(s);
    await expect(saveMediaProgress(s.student, resource.id, 10, 100)).rejects.toThrow(content.NotFoundError);
    await expect(addNote(s.student, { lectureId: s.lecture.id, resourceId: resource.id, text: "x", page: 1 })).rejects.toThrow(content.NotFoundError);
  });
});
