import { describe, expect, test } from "vitest";
import { createSession } from "@/lib/auth";
import { clock } from "@/lib/clock";
import { db } from "@/lib/db";
import * as content from "@/lib/services/content";
import * as notes from "@/lib/services/notes";
import { GET as exportRoute } from "@/app/api/notes/export/route";
import { makeUser } from "./helpers/factory";

async function setup() {
  const admin = await makeUser("ADMIN");
  const student = await makeUser();
  const course = await db.course.create({ data: { code: "DSP", title: "Digital Signal Processing" } });
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 7, title: "Filters", published: true });
  const video = await db.resource.create({ data: { lectureId: lecture.id, kind: "VIDEO", label: "Recording" } });
  const doc = await db.resource.create({ data: { lectureId: lecture.id, kind: "DOCUMENT", label: "Slides", position: 1 } });
  return { admin, student, course, lecture, video, doc };
}

test("clock formats seconds as m:ss and h:mm:ss", () => {
  expect(clock(0)).toBe("0:00");
  expect(clock(1421)).toBe("23:41");
  expect(clock(3723.9)).toBe("1:02:03");
  expect(clock(Number.NaN)).toBe("0:00");
});

describe("notes", () => {
  test("a note keeps the moment of the recording it was taken at", async () => {
    const { student, lecture, video } = await setup();
    const note = await notes.addNote(student, { lectureId: lecture.id, resourceId: video.id, timeSec: 1421.4, text: "Why $f_s \\ge 2f_{max}$?" });
    expect(note.timeSec).toBe(1421.4);
    expect(note.page).toBeNull();
    const list = await notes.listNotes(student, lecture.id);
    expect(list.map((n) => [n.text, n.timeSec, n.resourceId])).toEqual([["Why $f_s \\ge 2f_{max}$?", 1421.4, video.id]]);
  });

  test("a note on a document keeps the page; a plain note keeps neither", async () => {
    const { student, lecture, doc } = await setup();
    const onPage = await notes.addNote(student, { lectureId: lecture.id, resourceId: doc.id, page: 14, text: "See derivation" });
    const plain = await notes.addNote(student, { lectureId: lecture.id, text: "Revise before the exam" });
    expect([onPage.page, onPage.timeSec]).toEqual([14, null]);
    expect([plain.page, plain.timeSec, plain.resourceId]).toEqual([null, null, null]);
  });

  test("notes are private: another student sees none of them and cannot edit or delete them", async () => {
    const { student, lecture } = await setup();
    const other = await makeUser();
    const note = await notes.addNote(student, { lectureId: lecture.id, text: "mine" });
    expect(await notes.listNotes(other, lecture.id)).toEqual([]);
    await expect(notes.updateNote(other, note.id, "hacked")).rejects.toThrow();
    await expect(notes.deleteNote(other, note.id)).rejects.toThrow();
    expect((await notes.listNotes(student, lecture.id))[0].text).toBe("mine");
  });

  test("even an admin cannot read a student's notes", async () => {
    const { admin, student, lecture } = await setup();
    await notes.addNote(student, { lectureId: lecture.id, text: "private" });
    expect(await notes.listNotes(admin, lecture.id)).toEqual([]);
    expect(await notes.exportNotes(admin, { lectureId: lecture.id })).not.toContain("private");
  });

  test("the owner can edit and delete", async () => {
    const { student, lecture } = await setup();
    const note = await notes.addNote(student, { lectureId: lecture.id, text: "frist" });
    await notes.updateNote(student, note.id, "first");
    expect((await notes.listNotes(student, lecture.id))[0].text).toBe("first");
    await notes.deleteNote(student, note.id);
    expect(await notes.listNotes(student, lecture.id)).toEqual([]);
  });

  test("empty text, a resource from another lecture, and a hidden lecture are refused", async () => {
    const { admin, student, lecture, course } = await setup();
    const otherLecture = await content.saveLecture(admin, { courseId: course.id, number: 8, title: "Other", published: true });
    const foreign = await db.resource.create({ data: { lectureId: otherLecture.id, kind: "VIDEO", label: "X" } });
    await expect(notes.addNote(student, { lectureId: lecture.id, text: "   " })).rejects.toThrow();
    await expect(notes.addNote(student, { lectureId: lecture.id, resourceId: foreign.id, timeSec: 5, text: "x" })).rejects.toThrow();
    await db.lecture.update({ where: { id: lecture.id }, data: { published: false } });
    await expect(notes.addNote(student, { lectureId: lecture.id, text: "x" })).rejects.toThrow();
  });

  test("notes are listed in the order of the lecture: by recording time, then page, then when written", async () => {
    const { student, lecture, video, doc } = await setup();
    await notes.addNote(student, { lectureId: lecture.id, text: "general" });
    await notes.addNote(student, { lectureId: lecture.id, resourceId: doc.id, page: 3, text: "page 3" });
    await notes.addNote(student, { lectureId: lecture.id, resourceId: video.id, timeSec: 600, text: "ten minutes" });
    await notes.addNote(student, { lectureId: lecture.id, resourceId: video.id, timeSec: 60, text: "one minute" });
    expect((await notes.listNotes(student, lecture.id)).map((n) => n.text)).toEqual(["one minute", "ten minutes", "page 3", "general"]);
  });
});

describe("export as Markdown", () => {
  test("one lecture: heading, then each note with its time or page", async () => {
    const { student, lecture, video, doc } = await setup();
    await notes.addNote(student, { lectureId: lecture.id, resourceId: video.id, timeSec: 1421, text: "Aliasing example" });
    await notes.addNote(student, { lectureId: lecture.id, resourceId: doc.id, page: 14, text: "Line one\nLine two" });
    await notes.addNote(student, { lectureId: lecture.id, text: "No anchor" });
    expect(await notes.exportNotes(student, { lectureId: lecture.id })).toBe(
      [
        "# DSP — Digital Signal Processing",
        "",
        "## 7. Filters",
        "",
        "- **[23:41] Recording** — Aliasing example",
        "- **[p. 14] Slides** — Line one",
        "  Line two",
        "- No anchor",
        "",
      ].join("\n"),
    );
  });

  test("a whole course: every lecture that has notes, in lecture order; lectures hidden from the student are left out", async () => {
    const { admin, student, lecture, course } = await setup();
    const first = await content.saveLecture(admin, { courseId: course.id, number: 2, title: "Sampling", published: true });
    const hidden = await content.saveLecture(admin, { courseId: course.id, number: 3, title: "Secret", published: true });
    await content.saveLecture(admin, { courseId: course.id, number: 4, title: "Empty", published: true });
    await notes.addNote(student, { lectureId: lecture.id, text: "late" });
    await notes.addNote(student, { lectureId: first.id, text: "early" });
    await notes.addNote(student, { lectureId: hidden.id, text: "hidden note" });
    await db.lecture.update({ where: { id: hidden.id }, data: { published: false } });
    const md = await notes.exportNotes(student, { courseId: course.id });
    expect(md.indexOf("## 2. Sampling")).toBeGreaterThan(0);
    expect(md.indexOf("## 2. Sampling")).toBeLessThan(md.indexOf("## 7. Filters"));
    expect(md).not.toContain("Secret");
    expect(md).not.toContain("Empty");
  });

  test("GET /api/notes/export sends a Markdown file to the owner only", async () => {
    const { student, lecture } = await setup();
    await notes.addNote(student, { lectureId: lecture.id, text: "exported" });
    const url = `http://localhost:3000/api/notes/export?lectureId=${lecture.id}`;
    const mine = await exportRoute(new Request(url, { headers: { cookie: `sh_session=${await createSession(student.id)}` } }));
    expect(mine.status).toBe(200);
    expect(mine.headers.get("content-type")).toContain("text/markdown");
    expect(mine.headers.get("content-disposition")).toMatch(/^attachment; filename\*=UTF-8''.+\.md$/);
    expect(await mine.text()).toContain("exported");
    expect((await exportRoute(new Request(url))).status).toBe(401);
    const stranger = await makeUser();
    const theirs = await exportRoute(new Request(url, { headers: { cookie: `sh_session=${await createSession(stranger.id)}` } }));
    expect(await theirs.text()).not.toContain("exported");
    expect((await exportRoute(new Request("http://localhost:3000/api/notes/export", { headers: { cookie: `sh_session=${await createSession(student.id)}` } }))).status).toBe(400);
  });
});
