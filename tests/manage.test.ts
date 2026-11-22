import { describe, expect, test } from "vitest";
import { ForbiddenError } from "@/lib/auth";
import { db } from "@/lib/db";
import * as content from "@/lib/services/content";
import { makeCourse, makeUser } from "./helpers/factory";

const lectureInput = (courseId: string, extra: object = {}) => ({ courseId, number: 1, title: "Sampling", published: true, ...extra });

describe("who may edit (SPEC §4)", () => {
  test("a student cannot save a lecture", async () => {
    const student = await makeUser();
    const course = await makeCourse();
    await expect(content.saveLecture(student, lectureInput(course.id))).rejects.toBeInstanceOf(ForbiddenError);
  });

  test("an instructor cannot save a lecture in another instructor's course", async () => {
    const instructor = await makeUser("INSTRUCTOR");
    const other = await makeUser("INSTRUCTOR");
    const course = await makeCourse([other.id]);
    await expect(content.saveLecture(instructor, lectureInput(course.id))).rejects.toBeInstanceOf(ForbiddenError);
  });

  test("an instructor can save a lecture in their own course", async () => {
    const instructor = await makeUser("INSTRUCTOR");
    const course = await makeCourse([instructor.id]);
    const lecture = await content.saveLecture(instructor, lectureInput(course.id));
    expect(lecture.title).toBe("Sampling");
  });

  test("an instructor cannot move their lecture into a course they do not teach", async () => {
    const instructor = await makeUser("INSTRUCTOR");
    const mine = await makeCourse([instructor.id]);
    const theirs = await makeCourse();
    const lecture = await content.saveLecture(instructor, lectureInput(mine.id));
    await expect(content.saveLecture(instructor, lectureInput(theirs.id, { id: lecture.id }))).rejects.toBeInstanceOf(ForbiddenError);
  });

  test("only an admin can create or delete a course", async () => {
    const instructor = await makeUser("INSTRUCTOR");
    const admin = await makeUser("ADMIN");
    await expect(content.saveCourse(instructor, { code: "X", title: "X" })).rejects.toBeInstanceOf(ForbiddenError);
    const course = await content.saveCourse(admin, { code: "DSP", title: "Digital Signal Processing" });
    await content.setCourseInstructors(admin, course.id, [instructor.id]);
    await expect(content.deleteCourse(instructor, course.id)).rejects.toBeInstanceOf(ForbiddenError);
    await content.deleteCourse(admin, course.id);
    expect(await db.course.findUnique({ where: { id: course.id } })).toBeNull();
  });

  test("a student cannot delete a resource or a lecture", async () => {
    const admin = await makeUser("ADMIN");
    const student = await makeUser();
    const course = await makeCourse();
    const lecture = await content.saveLecture(admin, lectureInput(course.id));
    const link = await content.addLinkResource(admin, lecture.id, { label: "Notebook", url: "https://example.com/n" });
    await expect(content.deleteResource(student, link.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(content.deleteLecture(student, lecture.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("links", () => {
  test("only http and https links are accepted", async () => {
    const admin = await makeUser("ADMIN");
    const course = await makeCourse();
    const lecture = await content.saveLecture(admin, lectureInput(course.id));
    for (const url of ["javascript:alert(1)", "data:text/html,hi", "ftp://x.example", "not a url"]) {
      await expect(content.addLinkResource(admin, lecture.id, { label: "bad", url })).rejects.toThrow();
    }
    const ok = await content.addLinkResource(admin, lecture.id, { label: "ok", url: "https://notebooklm.google.com/x" });
    expect(ok.kind).toBe("LINK");
  });

  test("resources are added in order and can be reordered", async () => {
    const admin = await makeUser("ADMIN");
    const course = await makeCourse();
    const lecture = await content.saveLecture(admin, lectureInput(course.id));
    const a = await content.addLinkResource(admin, lecture.id, { label: "a", url: "https://a.example" });
    const b = await content.addLinkResource(admin, lecture.id, { label: "b", url: "https://b.example" });
    await content.reorderResources(admin, { lectureId: lecture.id }, [b.id, a.id]);
    const rows = await db.resource.findMany({ where: { lectureId: lecture.id }, orderBy: { position: "asc" } });
    expect(rows.map((r) => r.label)).toEqual(["b", "a"]);
  });
});

describe("what students see", () => {
  test("an unpublished lecture is hidden from students but visible to staff of the course", async () => {
    const admin = await makeUser("ADMIN");
    const student = await makeUser();
    const instructor = await makeUser("INSTRUCTOR");
    const outsider = await makeUser("INSTRUCTOR");
    const course = await makeCourse([instructor.id]);
    await content.saveLecture(admin, lectureInput(course.id, { number: 1, title: "Public" }));
    const draft = await content.saveLecture(admin, lectureInput(course.id, { number: 2, title: "Draft", published: false }));

    expect((await content.listLectures(course.id, student)).map((l) => l.title)).toEqual(["Public"]);
    expect((await content.listLectures(course.id, outsider)).map((l) => l.title)).toEqual(["Public"]);
    expect((await content.listLectures(course.id, instructor)).map((l) => l.title)).toEqual(["Public", "Draft"]);
    expect(await content.getLecture(draft.id, student)).toBeNull();
    expect((await content.getLecture(draft.id, admin))?.id).toBe(draft.id);
  });

  test("publishedAt is set the first time a lecture is published and kept afterwards", async () => {
    const admin = await makeUser("ADMIN");
    const course = await makeCourse();
    const draft = await content.saveLecture(admin, lectureInput(course.id, { published: false }));
    expect(draft.publishedAt).toBeNull();
    const published = await content.saveLecture(admin, lectureInput(course.id, { id: draft.id }));
    expect(published.publishedAt).toBeInstanceOf(Date);
    const again = await content.saveLecture(admin, lectureInput(course.id, { id: draft.id, title: "Renamed" }));
    expect(again.publishedAt).toEqual(published.publishedAt);
  });
});

describe("personal marks", () => {
  test("toggling 'done' and 'my course' switches on then off", async () => {
    const admin = await makeUser("ADMIN");
    const student = await makeUser();
    const course = await makeCourse();
    const lecture = await content.saveLecture(admin, lectureInput(course.id));
    expect(await content.toggleLectureDone(student, lecture.id)).toBe(true);
    expect(await content.toggleLectureDone(student, lecture.id)).toBe(false);
    expect(await content.toggleMyCourse(student, course.id)).toBe(true);
    expect(await content.toggleMyCourse(student, course.id)).toBe(false);
  });

  test("a student cannot mark an unpublished lecture as done", async () => {
    const admin = await makeUser("ADMIN");
    const student = await makeUser();
    const course = await makeCourse();
    const draft = await content.saveLecture(admin, lectureInput(course.id, { published: false }));
    await expect(content.toggleLectureDone(student, draft.id)).rejects.toThrow();
  });
});
