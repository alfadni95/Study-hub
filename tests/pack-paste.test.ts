// Staff paste a board, quiz or flashcards in the lecture's management page (no API needed).
import { describe, expect, test } from "vitest";
import { ForbiddenError } from "@/lib/auth";
import { db } from "@/lib/db";
import * as content from "@/lib/services/content";
import * as packs from "@/lib/services/packs";
import { makeCourse, makeUser } from "./helpers/factory";
import { goodPack } from "./pack.test";

async function setup() {
  const admin = await makeUser("ADMIN");
  const instructor = await makeUser("INSTRUCTOR");
  const outsider = await makeUser("INSTRUCTOR");
  const student = await makeUser();
  const course = await makeCourse([instructor.id]);
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "State space", published: true });
  return { admin, instructor, outsider, student, course, lecture };
}
const status = async (lectureId: string) => (await db.lecture.findUniqueOrThrow({ where: { id: lectureId } })).packStatus;
const LAB = "<!DOCTYPE html>\n<html lang=\"ar\" dir=\"rtl\"><body><button onclick=\"go()\">1</button><script>function go(){}</script></body></html>";

describe("pasting a part", () => {
  test("a pasted board is shown to students and does not mark the lecture as waiting for Claude", async () => {
    const s = await setup();
    await packs.savePastedPart(s.instructor, s.lecture.id, "board", LAB);
    expect(await packs.getBoardHtml(s.student, s.lecture.id)).toBe(LAB);
    expect((await packs.getPack(s.student, s.lecture.id))?.hasBoard).toBe(true);
    expect(await status(s.lecture.id)).toBe("NONE");
  });

  test("quiz and flashcards are pasted as JSON, as a list or wrapped in their name", async () => {
    const s = await setup();
    const { quiz, flashcards } = goodPack();
    await packs.savePastedPart(s.admin, s.lecture.id, "quiz", JSON.stringify(quiz));
    await packs.savePastedPart(s.admin, s.lecture.id, "flashcards", JSON.stringify({ flashcards }, null, 2));
    const pack = await packs.getPack(s.student, s.lecture.id);
    expect(pack?.quiz).toHaveLength(quiz.length);
    expect(pack?.flashcards).toHaveLength(flashcards.length);
  });

  test("a lecture waiting for Claude stays waiting; one with all five parts becomes READY", async () => {
    const s = await setup();
    await packs.setPackStatus(s.admin, s.lecture.id, "PENDING");
    await packs.savePastedPart(s.admin, s.lecture.id, "board", LAB);
    expect(await status(s.lecture.id)).toBe("PENDING");
    const { objectives, summary, quiz, flashcards } = goodPack();
    await packs.putPack(s.admin, s.lecture.id, { objectives, summary }, { partial: true });
    await packs.savePastedPart(s.admin, s.lecture.id, "quiz", JSON.stringify(quiz));
    await packs.savePastedPart(s.admin, s.lecture.id, "flashcards", JSON.stringify(flashcards));
    expect(await status(s.lecture.id)).toBe("READY");
  });

  test("bad JSON or an invalid part is refused with readable reasons; nothing changes and the lecture is not marked FAILED", async () => {
    const s = await setup();
    await packs.savePastedPart(s.admin, s.lecture.id, "board", LAB);
    const badJson = await packs.savePastedPart(s.admin, s.lecture.id, "quiz", "[{ question: 'x' ").catch((e) => e);
    expect(badJson).toBeInstanceOf(packs.PackInvalidError);
    expect(badJson.errors[0]).toMatch(/^quiz: this is not valid JSON/);
    const wrongAnswer = [{ ...goodPack().quiz[0], answer: 7 }, ...goodPack().quiz.slice(1, 3)];
    const invalid = await packs.savePastedPart(s.admin, s.lecture.id, "quiz", JSON.stringify(wrongAnswer)).catch((e) => e);
    expect(invalid.errors).toContain("quiz[1].answer: must be a whole number from 0 to 3 (got 7)");
    const notHtml = await packs.savePastedPart(s.admin, s.lecture.id, "board", "hello").catch((e) => e);
    expect(notHtml.errors[0]).toMatch(/^board: must be a complete HTML document/);
    expect(await packs.getBoardHtml(s.student, s.lecture.id)).toBe(LAB);
    expect((await packs.getPack(s.student, s.lecture.id))?.quiz).toBeNull();
    expect(await status(s.lecture.id)).toBe("NONE");
  });

  test("empty text is refused", async () => {
    const s = await setup();
    const empty = await packs.savePastedPart(s.admin, s.lecture.id, "board", "   ").catch((e) => e);
    expect(empty).toBeInstanceOf(packs.PackInvalidError);
  });

  test("only staff of the course can paste", async () => {
    const s = await setup();
    await expect(packs.savePastedPart(s.student, s.lecture.id, "board", LAB)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(packs.savePastedPart(s.outsider, s.lecture.id, "board", LAB)).rejects.toBeInstanceOf(ForbiddenError);
  });

  test("the current parts come back as text to edit", async () => {
    const s = await setup();
    expect(await packs.pastedParts(s.admin, s.lecture.id)).toEqual({ board: "", mindmap: "", explainer: "", quiz: "", flashcards: "" });
    await packs.savePastedPart(s.admin, s.lecture.id, "board", LAB);
    await packs.savePastedPart(s.admin, s.lecture.id, "quiz", JSON.stringify(goodPack().quiz));
    const parts = await packs.pastedParts(s.instructor, s.lecture.id);
    expect(parts.board).toBe(LAB);
    expect(JSON.parse(parts.quiz)[0].question).toBe(goodPack().quiz[0].question);
    expect(parts.flashcards).toBe("");
    await expect(packs.pastedParts(s.student, s.lecture.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("deleting a part", () => {
  test("a board, quiz or flashcards can be removed; the rest stays", async () => {
    const s = await setup();
    await packs.savePastedPart(s.admin, s.lecture.id, "board", LAB);
    await packs.savePastedPart(s.admin, s.lecture.id, "quiz", JSON.stringify(goodPack().quiz));
    await packs.deletePackPart(s.instructor, s.lecture.id, "board");
    expect((await packs.getPack(s.student, s.lecture.id))?.hasBoard).toBe(false);
    await expect(packs.getBoardHtml(s.student, s.lecture.id)).rejects.toBeInstanceOf(content.NotFoundError);
    expect((await packs.getPack(s.student, s.lecture.id))?.quiz).toHaveLength(goodPack().quiz.length);
    expect((await packs.pastedParts(s.admin, s.lecture.id)).board).toBe("");
  });

  test("removing the last part removes the pack; a complete pack that loses a part is no longer READY", async () => {
    const s = await setup();
    await packs.savePastedPart(s.admin, s.lecture.id, "flashcards", JSON.stringify(goodPack().flashcards));
    await packs.deletePackPart(s.admin, s.lecture.id, "flashcards");
    expect(await packs.getPack(s.student, s.lecture.id)).toBeNull();
    expect(await db.studyPack.count({ where: { lectureId: s.lecture.id } })).toBe(0);

    await packs.putPack(s.admin, s.lecture.id, goodPack());
    expect(await status(s.lecture.id)).toBe("READY");
    await packs.deletePackPart(s.admin, s.lecture.id, "quiz");
    expect(await status(s.lecture.id)).toBe("NONE");
    expect((await packs.getPack(s.student, s.lecture.id))?.quiz).toBeNull();
  });

  test("only staff of the course can delete; deleting a missing part is harmless", async () => {
    const s = await setup();
    await packs.savePastedPart(s.admin, s.lecture.id, "board", LAB);
    await expect(packs.deletePackPart(s.student, s.lecture.id, "board")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(packs.deletePackPart(s.outsider, s.lecture.id, "board")).rejects.toBeInstanceOf(ForbiddenError);
    await packs.deletePackPart(s.admin, s.lecture.id, "quiz");
    expect(await packs.getBoardHtml(s.student, s.lecture.id)).toBe(LAB);
  });
});
