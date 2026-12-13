// Per-slide Arabic translation and simple explanation («ترجمة وشرح») of a lecture's slides document.
import { describe, expect, test } from "vitest";
import { validatePack } from "@/lib/pack";
import { db } from "@/lib/db";
import { search } from "@/lib/search";
import * as content from "@/lib/services/content";
import * as packs from "@/lib/services/packs";
import { makeCourse, makeUser } from "./helpers/factory";
import { goodPack } from "./pack.test";

const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
export const slide = (page: number, extra: Record<string, unknown> = {}) => ({
  page,
  title: `الشريحة ${page}`,
  translation: `ترجمة الشريحة ${page}: $x^2$`,
  explanation: `- شرح مبسط للشريحة ${page}\n- مثال من الشريحة`,
  ...extra,
});
const errorsOf = (slideNotes: unknown) => {
  const result = validatePack({ slideNotes }, { partial: true });
  return result.ok ? [] : result.errors;
};
const notes = (slides: unknown[]) => ({ resourceId: "r1", slides });

async function setup() {
  const admin = await makeUser("ADMIN");
  const student = await makeUser();
  const course = await makeCourse();
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "Sensors", published: true });
  const other = await content.saveLecture(admin, { courseId: course.id, number: 2, title: "Other", published: true });
  const document = await db.resource.create({ data: { lectureId: lecture.id, kind: "DOCUMENT", label: "Slides" } });
  const video = await db.resource.create({ data: { lectureId: lecture.id, kind: "VIDEO", label: "Recording" } });
  const otherDocument = await db.resource.create({ data: { lectureId: other.id, kind: "DOCUMENT", label: "Other slides" } });
  return { admin, student, lecture, document, video, otherDocument };
}
const status = async (lectureId: string) => (await db.lecture.findUniqueOrThrow({ where: { id: lectureId } })).packStatus;

describe("slide notes rules", () => {
  test("entries are accepted in any order and kept in page order; the translation is optional", () => {
    const result = validatePack({ slideNotes: notes([slide(2), slide(1, { translation: undefined })]) }, { partial: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pack.slideNotes?.slides.map((s) => s.page)).toEqual([1, 2]);
    expect(result.pack.slideNotes?.slides[0].translation).toBeUndefined();
    expect(result.pack.slideNotes?.resourceId).toBe("r1");
  });

  test("each problem names the entry and field", () => {
    expect(errorsOf("text")).toEqual(["slideNotes: must be an object with resourceId and slides"]);
    expect(errorsOf({ slides: [slide(1)] })).toEqual(["slideNotes: must be an object with resourceId and slides"]);
    expect(errorsOf(notes([]))).toEqual(["slideNotes.slides: must have 1 to 300 items (it has 0)"]);
    expect(errorsOf(notes([slide(0)]))).toEqual(["slideNotes.slides[0].page: must be a whole number of at least 1"]);
    expect(errorsOf(notes([slide(1.5)]))).toEqual(["slideNotes.slides[0].page: must be a whole number of at least 1"]);
    expect(errorsOf(notes([slide(3), slide(3)]))).toEqual(["slideNotes.slides[1].page: page 3 appears twice"]);
    expect(errorsOf(notes([slide(1, { title: " " })]))).toEqual(["slideNotes.slides[0].title: must not be empty"]);
    expect(errorsOf(notes([slide(1, { title: "x".repeat(151) })]))).toEqual(["slideNotes.slides[0].title: must be at most 150 characters"]);
    expect(errorsOf(notes([slide(1, { explanation: words(151) })]))).toEqual(["slideNotes.slides[0].explanation: must be at most 150 words (it has 151)"]);
    expect(errorsOf(notes([slide(1, { explanation: "" })]))).toEqual(["slideNotes.slides[0].explanation: must not be empty"]);
    expect(errorsOf(notes([slide(1, { translation: words(301) })]))).toEqual(["slideNotes.slides[0].translation: must be at most 300 words (it has 301)"]);
    expect(errorsOf(notes(Array.from({ length: 301 }, (_, i) => slide(i + 1))))).toEqual(["slideNotes.slides: must have 1 to 300 items (it has 301)"]);
  });
});

describe("storing them", () => {
  test("stored for the lecture's document without changing READY", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    const part = { resourceId: s.document.id, slides: [slide(2), slide(1)] };
    await packs.putPack(s.admin, s.lecture.id, { slideNotes: part }, { partial: true });
    expect(await status(s.lecture.id)).toBe("READY");
    const view = await packs.getPack(s.student, s.lecture.id);
    expect(view?.slideNotes?.resourceId).toBe(s.document.id);
    expect(view?.slideNotes?.slides.map((x) => x.page)).toEqual([1, 2]);
    expect((await packs.getPackRaw(s.admin, s.lecture.id)).slideNotes?.slides).toHaveLength(2);
  });

  test("only slide notes on a new lecture do not make it READY", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, { slideNotes: { resourceId: s.document.id, slides: [slide(1)] } }, { partial: true });
    expect(await status(s.lecture.id)).toBe("PENDING");
  });

  test("a resource that is not a document of this lecture is refused, also on a dry run", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    for (const resourceId of [s.otherDocument.id, s.video.id, "nope"]) {
      for (const dryRun of [true, false]) {
        await expect(packs.putPack(s.admin, s.lecture.id, { slideNotes: { resourceId, slides: [slide(1)] } }, { partial: true, dryRun })).rejects.toMatchObject({
          errors: ["slideNotes.resourceId: must be a document of this lecture"],
        });
      }
    }
    expect((await packs.getPack(s.student, s.lecture.id))?.slideNotes).toBeNull();
    expect(await status(s.lecture.id)).toBe("READY");
  });

  test("a dry run with a good part stores nothing", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    await packs.putPack(s.admin, s.lecture.id, { slideNotes: { resourceId: s.document.id, slides: [slide(1)] } }, { partial: true, dryRun: true });
    expect((await packs.getPack(s.student, s.lecture.id))?.slideNotes).toBeNull();
  });
});

describe("reports and search", () => {
  test("a report on a slide keeps its title and explanation", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, { ...goodPack(), slideNotes: { resourceId: s.document.id, slides: [slide(1), slide(2)] } });
    await packs.createReport(s.student, { lectureId: s.lecture.id, part: "SLIDE_NOTE", itemId: "2", message: "الترجمة غير دقيقة" });
    const report = await db.errorReport.findFirstOrThrow();
    expect([report.part, report.itemId]).toEqual(["SLIDE_NOTE", "2"]);
    expect(report.excerpt).toBe(`${slide(2).title} — ${slide(2).explanation}`);
  });

  test("finds the lecture by a word only in a slide explanation", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, { ...goodPack(), slideNotes: { resourceId: s.document.id, slides: [slide(1, { explanation: "الموصلية الحرارية للمعدن" })] } });
    expect((await search(s.student, "الموصلية")).lectures.map((hit) => hit.lectureId)).toContain(s.lecture.id);
  });
});
