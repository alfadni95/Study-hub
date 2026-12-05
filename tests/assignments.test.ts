import fs from "node:fs";
import { describe, expect, test } from "vitest";
import { ForbiddenError, createSession } from "@/lib/auth";
import { parseRiyadhLocal } from "@/lib/dates";
import { db } from "@/lib/db";
import { storedPath } from "@/lib/files";
import * as assignments from "@/lib/services/assignments";
import * as content from "@/lib/services/content";
import { GET as serveFile } from "@/app/api/files/[id]/route";
import { POST as upload } from "@/app/api/upload/route";
import { makeCourse, makeUser } from "./helpers/factory";

const PDF = Buffer.from("%PDF-1.7\nhomework\n%%EOF\n");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24)]);
const MP3 = Buffer.concat([Buffer.from("ID3\x04\x00", "latin1"), Buffer.alloc(24)]);
const due = parseRiyadhLocal("2026-11-20T23:59");
const input = (courseId: string, extra: object = {}) => ({ courseId, title: "HW3", dueAt: due, published: true, ...extra });

async function setup() {
  const admin = await makeUser("ADMIN");
  const student = await makeUser();
  const course = await makeCourse();
  return { admin, student, course };
}
const cookieFor = async (userId: string) => `sh_session=${await createSession(userId)}`;
function attach(assignmentId: string, name: string, bytes: Buffer, cookie: string) {
  const body = new FormData();
  body.append("file", new File([new Uint8Array(bytes)], name));
  return upload(
    new Request(`http://localhost:3000/api/upload?assignmentId=${assignmentId}`, {
      method: "POST",
      body,
      headers: { cookie, origin: "http://localhost:3000" },
    }),
  );
}
const getFile = (id: string, cookie: string) =>
  serveFile(new Request(`http://localhost:3000/api/files/${id}`, { headers: { cookie } }), { params: Promise.resolve({ id }) });

describe("who may edit assignments", () => {
  test("a student cannot create, edit or delete", async () => {
    const { admin, student, course } = await setup();
    await expect(assignments.saveAssignment(student, input(course.id))).rejects.toBeInstanceOf(ForbiddenError);
    const a = await assignments.saveAssignment(admin, input(course.id));
    await expect(assignments.saveAssignment(student, input(course.id, { id: a.id, title: "x" }))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(assignments.deleteAssignment(student, a.id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  test("an instructor can only manage assignments of their own course", async () => {
    const { course } = await setup();
    const mine = await makeUser("INSTRUCTOR");
    const other = await makeUser("INSTRUCTOR");
    await content.setCourseInstructors(await makeUser("ADMIN"), course.id, [mine.id]);
    const a = await assignments.saveAssignment(mine, input(course.id));
    expect(a.title).toBe("HW3");
    await expect(assignments.saveAssignment(other, input(course.id))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(assignments.deleteAssignment(other, a.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("validation", () => {
  test("the due date is stored exactly", async () => {
    const { admin, course } = await setup();
    const a = await assignments.saveAssignment(admin, input(course.id));
    expect(a.dueAt.toISOString()).toBe("2026-11-20T20:59:00.000Z");
  });
  test("the submit link must be http or https; empty means none", async () => {
    const { admin, course } = await setup();
    await expect(assignments.saveAssignment(admin, input(course.id, { submitUrl: "javascript:alert(1)" }))).rejects.toThrow();
    expect((await assignments.saveAssignment(admin, input(course.id, { submitUrl: "" }))).submitUrl).toBeNull();
    expect((await assignments.saveAssignment(admin, input(course.id, { submitUrl: "https://lms.example/hw3" }))).submitUrl).toBe("https://lms.example/hw3");
  });
  test("a related lecture must belong to the same course", async () => {
    const { admin, course } = await setup();
    const otherCourse = await makeCourse();
    const foreign = await content.saveLecture(admin, { courseId: otherCourse.id, number: 1, title: "X", published: true });
    const own = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "Y", published: true });
    await expect(assignments.saveAssignment(admin, input(course.id, { lectureId: foreign.id }))).rejects.toThrow();
    expect((await assignments.saveAssignment(admin, input(course.id, { lectureId: own.id }))).lectureId).toBe(own.id);
  });
});

describe("what students see", () => {
  test("only published assignments are listed for students; staff also see drafts", async () => {
    const { admin, student, course } = await setup();
    await assignments.saveAssignment(admin, input(course.id, { title: "Visible" }));
    await assignments.saveAssignment(admin, input(course.id, { title: "Hidden", published: false }));
    const titles = async (u: typeof admin) => (await assignments.listAssignments(u, { courseId: course.id })).map((a) => a.title).sort();
    expect(await titles(student)).toEqual(["Visible"]);
    expect(await titles(admin)).toEqual(["Hidden", "Visible"]);
  });

  test("the list is sorted by due date and carries the student's own done mark", async () => {
    const { admin, student, course } = await setup();
    const later = await assignments.saveAssignment(admin, input(course.id, { title: "Later", dueAt: parseRiyadhLocal("2026-12-01T10:00") }));
    const sooner = await assignments.saveAssignment(admin, input(course.id, { title: "Sooner", dueAt: parseRiyadhLocal("2026-11-18T10:00") }));
    expect(await assignments.toggleAssignmentDone(student, later.id)).toBe(true);
    const list = await assignments.listAssignments(student, { courseId: course.id });
    expect(list.map((a) => [a.title, a.isDone])).toEqual([["Sooner", false], ["Later", true]]);
    const other = await makeUser();
    expect((await assignments.listAssignments(other, { courseId: course.id })).every((a) => !a.isDone)).toBe(true);
    expect(await assignments.toggleAssignmentDone(student, later.id)).toBe(false);
    expect(sooner.id).toBeTruthy();
  });

  test("a student cannot mark a hidden assignment as done", async () => {
    const { admin, student, course } = await setup();
    const hidden = await assignments.saveAssignment(admin, input(course.id, { published: false }));
    await expect(assignments.toggleAssignmentDone(student, hidden.id)).rejects.toThrow();
  });
});

describe("attachments", () => {
  test("staff can attach a PDF and an image; audio is not accepted", async () => {
    const { admin, course } = await setup();
    const a = await assignments.saveAssignment(admin, input(course.id));
    const cookie = await cookieFor(admin.id);
    expect((await attach(a.id, "hw3.pdf", PDF, cookie)).status).toBe(200);
    expect((await attach(a.id, "figure.png", PNG, cookie)).status).toBe(200);
    expect((await attach(a.id, "voice.mp3", MP3, cookie)).status).toBe(415);
    expect(await db.assignmentAttachment.count({ where: { assignmentId: a.id } })).toBe(2);
  });

  test("a student cannot attach files", async () => {
    const { admin, student, course } = await setup();
    const a = await assignments.saveAssignment(admin, input(course.id));
    expect((await attach(a.id, "hw3.pdf", PDF, await cookieFor(student.id))).status).toBe(403);
  });

  test("students can download attachments of published assignments only", async () => {
    const { admin, student, course } = await setup();
    const a = await assignments.saveAssignment(admin, input(course.id));
    await attach(a.id, "hw3.pdf", PDF, await cookieFor(admin.id));
    const { fileId } = await db.assignmentAttachment.findFirstOrThrow({ where: { assignmentId: a.id } });
    const cookie = await cookieFor(student.id);
    expect((await getFile(fileId, cookie)).status).toBe(200);
    await assignments.saveAssignment(admin, input(course.id, { id: a.id, published: false }));
    expect((await getFile(fileId, cookie)).status).toBe(404);
  });

  test("deleting an attachment or the assignment removes the files from disk", async () => {
    const { admin, course } = await setup();
    const a = await assignments.saveAssignment(admin, input(course.id));
    const cookie = await cookieFor(admin.id);
    await attach(a.id, "one.pdf", PDF, cookie);
    await attach(a.id, "two.pdf", PDF, cookie);
    const rows = await db.assignmentAttachment.findMany({ where: { assignmentId: a.id }, include: { file: true } });
    const [first, second] = rows.map((r) => storedPath(r.file));
    await assignments.deleteAttachment(admin, a.id, rows[0].fileId);
    expect(fs.existsSync(first)).toBe(false);
    expect(fs.existsSync(second)).toBe(true);
    await assignments.deleteAssignment(admin, a.id);
    expect(fs.existsSync(second)).toBe(false);
  });
});

describe("homework on the lecture page", () => {
  test("a lecture's homework: only its own, drafts for staff only, with file type and size", async () => {
    const { admin, student, course } = await setup();
    const l1 = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "L1", published: true });
    const l2 = await content.saveLecture(admin, { courseId: course.id, number: 2, title: "L2", published: true });
    const a1 = await assignments.saveAssignment(admin, input(course.id, { title: "A1", lectureId: l1.id, dueAt: parseRiyadhLocal("2026-11-20T23:59") }));
    await assignments.saveAssignment(admin, input(course.id, { title: "A2", lectureId: l1.id, published: false, dueAt: parseRiyadhLocal("2026-11-21T23:59") }));
    await assignments.saveAssignment(admin, input(course.id, { title: "A3", lectureId: l2.id }));
    expect((await attach(a1.id, "problems.pdf", PDF, await cookieFor(admin.id))).status).toBe(200);

    const mine = await assignments.listAssignments(student, { lectureId: l1.id });
    expect(mine.map((a) => a.title)).toEqual(["A1"]);
    expect(mine[0].attachments[0].file.mime).toBe("application/pdf");
    expect(Number(mine[0].attachments[0].file.size)).toBeGreaterThan(0);
    expect((await assignments.listAssignments(admin, { lectureId: l1.id })).map((a) => a.title)).toEqual(["A1", "A2"]);
  });
});
