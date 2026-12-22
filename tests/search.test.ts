import { beforeAll, describe, expect, test } from "vitest";
import { db } from "@/lib/db";
import { ensureSearchIndex, normalizeArabic, search } from "@/lib/search";
import * as content from "@/lib/services/content";
import * as discussion from "@/lib/services/discussion";
import * as notes from "@/lib/services/notes";
import * as packs from "@/lib/services/packs";
import { makeCourse, makeUser } from "./helpers/factory";
import { goodPack } from "./pack.test";

beforeAll(async () => {
  await ensureSearchIndex();
});

let n = 0;
async function setup() {
  n += 1;
  const admin = await makeUser("ADMIN");
  const instructor = await makeUser("INSTRUCTOR");
  const student = await makeUser();
  const other = await makeUser();
  const course = await makeCourse([instructor.id]);
  const word = `kw${n}x`; // a word unique to this test, so tests do not see each other's rows
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: `تحويل Z ${word}`, published: true });
  return { admin, instructor, student, other, course, lecture, word };
}
const ids = (hits: { refId: string }[]) => hits.map((h) => h.refId);

describe("normalizeArabic", () => {
  test("removes tashkeel and tatweel and unifies letter forms", () => {
    expect(normalizeArabic("أَحْمَد")).toBe("احمد");
    expect(normalizeArabic("مدرسة")).toBe("مدرسه");
    expect(normalizeArabic("على")).toBe("علي");
    expect(normalizeArabic("إآ")).toBe("اا");
    expect(normalizeArabic("تـــحويل")).toBe("تحويل");
    expect(normalizeArabic("Sampling DSP")).toBe("sampling dsp");
  });
});

describe("search", () => {
  test("a hit names its course, number and title apart, so the page can show the course's colour", async () => {
    const s = await setup();
    const lecture = await content.saveLecture(s.admin, { courseId: s.course.id, number: 6, title: `Lecture 6: Stability only${s.word}`, published: true });
    await discussion.createPost(s.student, { lectureId: lecture.id, text: `why only${s.word}` });
    const found = await search(s.student, `only${s.word}`);
    const place = { lectureId: lecture.id, courseId: s.course.id, code: s.course.code, number: 6, title: `Stability only${s.word}` };
    expect(found.lectures).toEqual([{ refId: lecture.id, snippet: "", ...place }]);
    expect(found.posts[0]).toMatchObject({ ...place, snippet: `why only${s.word}` });
  });

  test("finds a lecture by title, objective and summary; a partial word matches", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, { ...goodPack(), objectives: ["Derive the aliasing frequency", "Explain sampling", "Compute $f_s$"], summary: `Nyquist quorumword${s.word} explained.` });
    expect(ids((await search(s.student, s.word)).lectures)).toEqual([s.lecture.id]);
    expect(ids((await search(s.student, `تحوي ${s.word}`)).lectures)).toEqual([s.lecture.id]);
    expect(ids((await search(s.student, `quorumword${s.word}`)).lectures)).toEqual([s.lecture.id]);
    expect(ids((await search(s.student, `aliasing ${s.word}`)).lectures)).toEqual([s.lecture.id]);
    const hit = (await search(s.student, s.word)).lectures[0];
    expect(hit).toMatchObject({ lectureId: s.lecture.id, title: expect.stringContaining("تحويل") });
  });

  test("Arabic without hamza or tashkeel finds the written form", async () => {
    const s = await setup();
    await discussion.createPost(s.student, { lectureId: s.lecture.id, text: `سؤالٌ عن الإزاحة الأولى ${s.word}` });
    expect((await search(s.other, `الازاحه ${s.word}`)).posts).toHaveLength(1);
    expect((await search(s.other, `سؤال ${s.word}`)).posts).toHaveLength(1);
  });

  test("notes are found only by their owner", async () => {
    const s = await setup();
    await notes.addNote(s.student, { lectureId: s.lecture.id, text: `my private ${s.word}` });
    expect((await search(s.student, s.word)).notes).toHaveLength(1);
    expect((await search(s.other, s.word)).notes).toHaveLength(0);
    expect((await search(s.admin, s.word)).notes).toHaveLength(0);
  });

  test("posts and lectures on hidden lectures are not returned to students, but are to staff of the course", async () => {
    const s = await setup();
    await discussion.createPost(s.student, { lectureId: s.lecture.id, text: `post ${s.word}` });
    await content.saveLecture(s.admin, { id: s.lecture.id, courseId: s.course.id, number: 1, title: s.lecture.title, published: false });
    const forStudent = await search(s.other, s.word);
    expect([forStudent.lectures.length, forStudent.posts.length]).toEqual([0, 0]);
    const forStaff = await search(s.instructor, s.word);
    expect([forStaff.lectures.length, forStaff.posts.length]).toEqual([1, 1]);
    const outsider = await makeUser("INSTRUCTOR");
    expect((await search(outsider, s.word)).lectures).toHaveLength(0);
  });

  test("edited and deleted content updates the index", async () => {
    const s = await setup();
    const post = await discussion.createPost(s.student, { lectureId: s.lecture.id, text: `before${s.word}` });
    await discussion.updatePost(s.student, post.id, `after${s.word}`);
    expect((await search(s.other, `before${s.word}`)).posts).toHaveLength(0);
    expect((await search(s.other, `after${s.word}`)).posts).toHaveLength(1);
    await discussion.deletePost(s.student, post.id);
    expect((await search(s.other, `after${s.word}`)).posts).toHaveLength(0);
    const note = await notes.addNote(s.student, { lectureId: s.lecture.id, text: `note${s.word}` });
    await notes.updateNote(s.student, note.id, `changed${s.word}`);
    expect((await search(s.student, `note${s.word}`)).notes).toHaveLength(0);
    await notes.deleteNote(s.student, note.id);
    expect((await search(s.student, `changed${s.word}`)).notes).toHaveLength(0);
    await content.saveLecture(s.admin, { id: s.lecture.id, courseId: s.course.id, number: 1, title: `renamed${s.word}`, published: true });
    expect((await search(s.student, `renamed${s.word}`)).lectures).toHaveLength(1);
    await content.deleteLecture(s.admin, s.lecture.id);
    expect((await search(s.admin, `renamed${s.word}`)).lectures).toHaveLength(0);
  });

  test("odd characters in the query are treated as words", async () => {
    const s = await setup();
    for (const query of ['"', "*", "a - b", "NEAR(x)", "(DSP", "AND", "", "   ", "OR NOT", "col:val", "^x"]) {
      await expect(search(s.student, query)).resolves.toBeTruthy();
    }
    expect((await search(s.student, `"${s.word}"`)).lectures).toHaveLength(1);
    expect((await search(s.student, `(${s.word}*`)).lectures).toHaveLength(1);
    expect((await search(s.student, `-${s.word}`)).lectures).toHaveLength(1);
  });

  test("the index is rebuilt from the database when it is empty", async () => {
    const s = await setup();
    await db.$executeRawUnsafe("DELETE FROM search_index");
    await ensureSearchIndex();
    expect((await search(s.student, s.word)).lectures).toHaveLength(1);
  });
});
