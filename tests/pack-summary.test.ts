// The general summary («ملخص عام») and the overview's second-language version of a lecture's study pack.
import { describe, expect, test } from "vitest";
import { validatePack } from "@/lib/pack";
import { db } from "@/lib/db";
import { search } from "@/lib/search";
import * as content from "@/lib/services/content";
import * as packs from "@/lib/services/packs";
import { makeCourse, makeUser } from "./helpers/factory";
import { goodPack } from "./pack.test";

export const SHEET = "## Signals\n- A signal carries the measured quantity\n- $SNR = 10\\log_{10}(P_s/P_n)$\n## Remember\nNoise adds power.";
export const TRANSLATION = {
  lang: "ar" as const,
  objectives: ["شرح المستشعر ودوره", "حساب نسبة الإشارة إلى الضوضاء SNR", "مقارنة مصادر الضوضاء"],
  summary: "يربط نظام القياس العملية بالمراقب عبر المستشعر ومعالجة الإشارة.",
  generalSummary: "## الإشارات\n- الإشارة تحمل الكمية المقاسة\n## تذكّر\nالضوضاء تضيف قدرة.",
};
const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
const errorsOf = (input: unknown) => {
  const result = validatePack(input, { partial: true });
  return result.ok ? [] : result.errors;
};

async function setup() {
  const admin = await makeUser("ADMIN");
  const student = await makeUser();
  const course = await makeCourse();
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "Signals", published: true });
  return { admin, student, course, lecture };
}
const status = async (lectureId: string) => (await db.lecture.findUniqueOrThrow({ where: { id: lectureId } })).packStatus;

describe("general summary rules", () => {
  test("a sheet with topic headings is accepted", () => {
    expect(errorsOf({ generalSummary: SHEET })).toEqual([]);
  });
  test("needs at least one ## heading and at most 900 words", () => {
    expect(errorsOf({ generalSummary: "just a paragraph" })[0]).toMatch(/^generalSummary: .*## /);
    expect(errorsOf({ generalSummary: `## A\n${words(900)}` })).toEqual(["generalSummary: must be at most 900 words (it has 902)"]);
    expect(errorsOf({ generalSummary: "  " })).toEqual(["generalSummary: must not be empty"]);
  });
});

describe("translation rules", () => {
  test("a full translation is accepted", () => {
    expect(errorsOf({ translation: TRANSLATION })).toEqual([]);
    const overviewOnly = { lang: TRANSLATION.lang, objectives: TRANSLATION.objectives, summary: TRANSLATION.summary };
    expect(errorsOf({ translation: overviewOnly })).toEqual([]);
  });
  test("each problem names the translation's field", () => {
    expect(errorsOf({ translation: { ...TRANSLATION, lang: "fr" } })).toEqual(['translation.lang: must be "ar" or "en"']);
    expect(errorsOf({ translation: { ...TRANSLATION, objectives: ["a", "b", "c", "d", "e", "f", "g"] } })).toEqual(["translation.objectives: must have 3 to 6 items (it has 7)"]);
    expect(errorsOf({ translation: { ...TRANSLATION, summary: words(81) } })).toEqual(["translation.summary: must be at most 80 words (it has 81)"]);
    expect(errorsOf({ translation: { ...TRANSLATION, summary: undefined } })).toEqual(["translation.summary: must not be empty"]);
    expect(errorsOf({ translation: { ...TRANSLATION, generalSummary: "no heading" } })[0]).toMatch(/^translation\.generalSummary: /);
    expect(errorsOf({ translation: "text" })).toEqual(["translation: must be an object with lang, objectives and summary"]);
  });
});

describe("storing them", () => {
  test("a whole pack with both is READY; adding or a refused one never changes READY", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, { ...goodPack(), generalSummary: SHEET, translation: TRANSLATION });
    expect(await status(s.lecture.id)).toBe("READY");
    await expect(packs.putPack(s.admin, s.lecture.id, { translation: { ...TRANSLATION, summary: words(81) } }, { partial: true })).rejects.toThrow(/translation\.summary/);
    expect(await status(s.lecture.id)).toBe("READY");
    expect((await packs.getPack(s.student, s.lecture.id))?.translation?.summary).toBe(TRANSLATION.summary);
  });

  test("only these parts on a new lecture do not make it READY", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, { generalSummary: SHEET, translation: TRANSLATION }, { partial: true });
    expect(await status(s.lecture.id)).toBe("PENDING");
  });

  test("the student view and the raw pack carry both", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, { ...goodPack(), generalSummary: SHEET, translation: TRANSLATION });
    const view = await packs.getPack(s.student, s.lecture.id);
    expect(view?.generalSummary).toBe(SHEET);
    expect(view?.translation).toEqual(TRANSLATION);
    const raw = await packs.getPackRaw(s.admin, s.lecture.id);
    expect(raw.generalSummary).toBe(SHEET);
    expect(raw.translation).toEqual(TRANSLATION);
  });

  test("a pack without them shows null", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    const view = await packs.getPack(s.student, s.lecture.id);
    expect(view?.generalSummary).toBeNull();
    expect(view?.translation).toBeNull();
  });
});

describe("reports keep the version the student saw", () => {
  test("general summary and summary, in the slides' language or the translation", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, { ...goodPack(), generalSummary: SHEET, translation: TRANSLATION });
    await packs.createReport(s.student, { lectureId: s.lecture.id, part: "GENERAL_SUMMARY", message: "Formula is wrong" });
    await packs.createReport(s.student, { lectureId: s.lecture.id, part: "GENERAL_SUMMARY", itemId: "ar", message: "ترجمة غير دقيقة" });
    await packs.createReport(s.student, { lectureId: s.lecture.id, part: "SUMMARY", itemId: "ar", message: "خطأ" });
    const reports = await db.errorReport.findMany({ orderBy: { createdAt: "asc" } });
    expect(reports.map((r) => [r.part, r.itemId, r.excerpt])).toEqual([
      ["GENERAL_SUMMARY", null, SHEET],
      ["GENERAL_SUMMARY", "ar", TRANSLATION.generalSummary],
      ["SUMMARY", "ar", TRANSLATION.summary],
    ]);
  });
});

describe("search", () => {
  test("finds an English lecture by a word of its Arabic translation or its general summary", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, { ...goodPack(), generalSummary: `${SHEET}\nThermocouple`, translation: TRANSLATION });
    expect((await search(s.student, "المستشعر")).lectures.map((hit) => hit.lectureId)).toContain(s.lecture.id);
    expect((await search(s.student, "Thermocouple")).lectures.map((hit) => hit.lectureId)).toContain(s.lecture.id);
  });
});
