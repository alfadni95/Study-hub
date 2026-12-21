import { describe, expect, test } from "vitest";
import { createSession, ForbiddenError } from "@/lib/auth";
import { GET as boardRoute } from "@/app/api/packs/[lectureId]/board/route";
import { db } from "@/lib/db";
import * as content from "@/lib/services/content";
import * as packs from "@/lib/services/packs";
import * as tokens from "@/lib/services/tokens";
import { makeCourse, makeUser } from "./helpers/factory";
import { goodPack } from "./pack.test";

async function setup() {
  const admin = await makeUser("ADMIN");
  const student = await makeUser();
  const instructor = await makeUser("INSTRUCTOR");
  const course = await makeCourse([instructor.id]);
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "Sampling", published: true });
  return { admin, student, instructor, course, lecture };
}

describe("counts for the course page", () => {
  test("questions and flashcards per lecture; a lecture without a pack has no entry", async () => {
    const s = await setup();
    const empty = await content.saveLecture(s.admin, { courseId: s.course.id, number: 2, title: "Later", published: true });
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    expect(await packs.packCounts([s.lecture.id, empty.id])).toEqual({ [s.lecture.id]: { quiz: 10, flashcards: 20 } });
  });
});

describe("uploading a pack", () => {
  test("a complete valid pack is stored and the lecture becomes READY", async () => {
    const s = await setup();
    await packs.setPackStatus(s.admin, s.lecture.id, "PENDING");
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    const lecture = await db.lecture.findUniqueOrThrow({ where: { id: s.lecture.id } });
    expect([lecture.packStatus, lecture.packError]).toEqual(["READY", null]);
    const view = await packs.getPack(s.student, s.lecture.id);
    expect(view?.objectives).toHaveLength(3);
    expect(view?.quiz).toHaveLength(10);
    expect(view?.flashcards).toHaveLength(20);
    expect(view?.hasBoard).toBe(true);
    expect(await packs.getBoardHtml(s.student, s.lecture.id)).toContain("<h1>Sampling</h1>");
  });

  test("an invalid pack is rejected with its problems, stores nothing, and marks the lecture FAILED with the reason", async () => {
    const s = await setup();
    const bad = { ...goodPack(), summary: Array.from({ length: 90 }, () => "w").join(" ") };
    const error = await packs.putPack(s.admin, s.lecture.id, bad).catch((e) => e);
    expect(error).toBeInstanceOf(packs.PackInvalidError);
    expect(error.errors).toEqual(["summary: must be at most 80 words (it has 90)"]);
    const lecture = await db.lecture.findUniqueOrThrow({ where: { id: s.lecture.id } });
    expect(lecture.packStatus).toBe("FAILED");
    expect(lecture.packError).toContain("at most 80 words");
    expect(await packs.getPack(s.student, s.lecture.id)).toBeNull();
  });

  test("a rejected upload does not damage a pack that is already published", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    await packs.putPack(s.admin, s.lecture.id, { ...goodPack(), objectives: ["only one"] }).catch(() => undefined);
    const lecture = await db.lecture.findUniqueOrThrow({ where: { id: s.lecture.id } });
    expect(lecture.packStatus).toBe("READY");
    expect((await packs.getPack(s.student, s.lecture.id))?.objectives).toHaveLength(3);
  });

  test("a dry run checks without storing or changing the status", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack(), { dryRun: true });
    expect(await packs.getPack(s.student, s.lecture.id)).toBeNull();
    await expect(packs.putPack(s.admin, s.lecture.id, { ...goodPack(), quiz: [] }, { dryRun: true })).rejects.toBeInstanceOf(packs.PackInvalidError);
    expect((await db.lecture.findUniqueOrThrow({ where: { id: s.lecture.id } })).packStatus).toBe("NONE");
  });

  test("one part can be replaced on its own (regenerate); the others stay", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    await packs.putPack(s.admin, s.lecture.id, { summary: "A shorter summary." }, { partial: true });
    const view = await packs.getPack(s.student, s.lecture.id);
    expect(view?.summary).toBe("A shorter summary.");
    expect(view?.quiz).toHaveLength(10);
    expect((await db.lecture.findUniqueOrThrow({ where: { id: s.lecture.id } })).packStatus).toBe("READY");
  });

  test("parts uploaded one by one: READY only when all five are there", async () => {
    const s = await setup();
    await packs.setPackStatus(s.admin, s.lecture.id, "PENDING");
    const { board, ...rest } = goodPack();
    await packs.putPack(s.admin, s.lecture.id, rest, { partial: true });
    expect((await db.lecture.findUniqueOrThrow({ where: { id: s.lecture.id } })).packStatus).toBe("PENDING");
    await packs.putPack(s.admin, s.lecture.id, { board }, { partial: true });
    expect((await db.lecture.findUniqueOrThrow({ where: { id: s.lecture.id } })).packStatus).toBe("READY");
  });

  test("students cannot upload; instructors only for their own course", async () => {
    const s = await setup();
    const outsider = await makeUser("INSTRUCTOR");
    await expect(packs.putPack(s.student, s.lecture.id, goodPack())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(packs.putPack(outsider, s.lecture.id, goodPack())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(packs.setPackStatus(s.student, s.lecture.id, "PENDING")).rejects.toBeInstanceOf(ForbiddenError);
    await packs.putPack(s.instructor, s.lecture.id, goodPack());
  });

  test("a pack of a hidden lecture is not shown to students", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    await db.lecture.update({ where: { id: s.lecture.id }, data: { published: false } });
    expect(await packs.getPack(s.student, s.lecture.id)).toBeNull();
    await expect(packs.getBoardHtml(s.student, s.lecture.id)).rejects.toThrow();
    expect(await packs.getPack(s.admin, s.lecture.id)).not.toBeNull();
  });

  test("pending list: lectures waiting for a pack, with whether their slides are ready", async () => {
    const s = await setup();
    const other = await content.saveLecture(s.admin, { courseId: s.course.id, number: 2, title: "Other", published: true });
    await db.resource.create({ data: { lectureId: s.lecture.id, kind: "DOCUMENT", label: "Slides", status: "READY", pdfFileId: null } });
    await packs.setPackStatus(s.admin, s.lecture.id, "PENDING");
    const pending = await packs.pendingLectures(s.admin);
    expect(pending.map((l) => l.id)).toContain(s.lecture.id);
    expect(pending.map((l) => l.id)).not.toContain(other.id);
    expect(await packs.pendingLectures(s.student)).toEqual([]);
  });
});

describe("quiz attempts", () => {
  test("the score is worked out on the server and the attempt is private", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    const quiz = (await packs.getPack(s.student, s.lecture.id))!.quiz!;
    const answers = Object.fromEntries(quiz.map((item, i) => [item.id, i < 7 ? 2 : 0]));
    const result = await packs.saveQuizAttempt(s.student, s.lecture.id, answers);
    expect([result.score, result.total]).toEqual([7, 10]);
    expect(result.wrongIds).toEqual(quiz.slice(7).map((item) => item.id));
    const other = await makeUser();
    expect(await packs.lastQuizAttempt(other, s.lecture.id)).toBeNull();
    expect((await packs.lastQuizAttempt(s.student, s.lecture.id))?.score).toBe(7);
  });

  test("retrying only some questions scores only those", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    const quiz = (await packs.getPack(s.student, s.lecture.id))!.quiz!;
    const result = await packs.saveQuizAttempt(s.student, s.lecture.id, { [quiz[0].id]: 2, [quiz[1].id]: 1, unknown: 2 });
    expect([result.score, result.total]).toEqual([1, 2]);
  });
});

describe("flashcards (Leitner boxes)", () => {
  const day = 86_400_000;
  const t0 = new Date("2026-11-20T09:00:00Z");

  test("new cards are due; 'Got it' moves a card up and schedules it later; 'Again' sends it back to box 1, due now", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    let queue = await packs.flashcardQueue(s.student, s.lecture.id, t0);
    expect(queue.due).toHaveLength(20);
    const cardId = queue.due[0].id;

    expect(await packs.reviewCard(s.student, s.lecture.id, cardId, "good", t0)).toMatchObject({ box: 2, dueAt: new Date(t0.getTime() + 1 * day) });
    queue = await packs.flashcardQueue(s.student, s.lecture.id, t0);
    expect(queue.due.map((c) => c.id)).not.toContain(cardId);
    expect(queue.due).toHaveLength(19);

    const later = new Date(t0.getTime() + 1 * day);
    expect((await packs.flashcardQueue(s.student, s.lecture.id, later)).due.map((c) => c.id)).toContain(cardId);
    expect(await packs.reviewCard(s.student, s.lecture.id, cardId, "good", later)).toMatchObject({ box: 3, dueAt: new Date(later.getTime() + 3 * day) });
    expect(await packs.reviewCard(s.student, s.lecture.id, cardId, "again", later)).toMatchObject({ box: 1, dueAt: later });
  });

  test("the intervals grow 1, 3, 7, 14, 30 days and the top box is 5", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    const cardId = (await packs.flashcardQueue(s.student, s.lecture.id, t0)).due[0].id;
    const seen: number[][] = [];
    for (let i = 0; i < 6; i++) {
      const state = await packs.reviewCard(s.student, s.lecture.id, cardId, "good", t0);
      seen.push([state.box, Math.round((state.dueAt.getTime() - t0.getTime()) / day)]);
    }
    expect(seen).toEqual([[2, 1], [3, 3], [4, 7], [5, 14], [5, 30], [5, 30]]);
  });

  test("each student has their own boxes; an unknown card is refused", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    const cardId = (await packs.flashcardQueue(s.student, s.lecture.id, t0)).due[0].id;
    await packs.reviewCard(s.student, s.lecture.id, cardId, "good", t0);
    const other = await makeUser();
    expect((await packs.flashcardQueue(other, s.lecture.id, t0)).due).toHaveLength(20);
    await expect(packs.reviewCard(s.student, s.lecture.id, "nope", "good", t0)).rejects.toThrow();
  });
});

describe("error reports", () => {
  test("a student reports a question; staff see it with what the question said; resolving closes it", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    const quiz = (await packs.getPack(s.student, s.lecture.id))!.quiz!;
    const report = await packs.createReport(s.student, { lectureId: s.lecture.id, part: "QUIZ", itemId: quiz[2].id, message: "The answer should be b" });
    expect(report.excerpt).toBe("Question 2?");
    expect((await packs.listReports(s.admin, "OPEN")).map((r) => r.id)).toContain(report.id);
    expect((await packs.listReports(s.instructor, "OPEN")).map((r) => r.id)).toContain(report.id);
    await packs.resolveReport(s.admin, report.id, { status: "RESOLVED", resolution: "Fixed the answer key" });
    expect((await packs.listReports(s.admin, "OPEN")).map((r) => r.id)).not.toContain(report.id);
    const closed = await db.errorReport.findUniqueOrThrow({ where: { id: report.id } });
    expect([closed.status, closed.resolution]).toEqual(["RESOLVED", "Fixed the answer key"]);
    expect(closed.resolvedAt).toBeInstanceOf(Date);
  });

  test("students cannot list or resolve reports; other instructors do not see them; empty messages and hidden lectures are refused", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    const report = await packs.createReport(s.student, { lectureId: s.lecture.id, part: "SUMMARY", message: "Typo" });
    const outsider = await makeUser("INSTRUCTOR");
    expect(await packs.listReports(s.student, "OPEN")).toEqual([]);
    expect((await packs.listReports(outsider, "OPEN")).map((r) => r.id)).not.toContain(report.id);
    await expect(packs.resolveReport(s.student, report.id, { status: "DISMISSED" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(packs.resolveReport(outsider, report.id, { status: "DISMISSED" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(packs.createReport(s.student, { lectureId: s.lecture.id, part: "SUMMARY", message: " " })).rejects.toThrow();
    await expect(packs.createReport(s.student, { lectureId: s.lecture.id, part: "NONSENSE" as "QUIZ", message: "x" })).rejects.toThrow();
    await db.lecture.update({ where: { id: s.lecture.id }, data: { published: false } });
    await expect(packs.createReport(s.student, { lectureId: s.lecture.id, part: "SUMMARY", message: "x" })).rejects.toThrow();
  });
});

describe("API tokens", () => {
  test("a token is shown once, stored hashed, and identifies its admin", async () => {
    const admin = await makeUser("ADMIN");
    const { token, row } = await tokens.createApiToken(admin, "laptop");
    expect(token).toMatch(/^shk_[A-Za-z0-9_-]{40,}$/);
    expect(row.tokenHash).not.toContain(token);
    expect(JSON.stringify(await tokens.listApiTokens(admin))).not.toContain(token);
    expect((await tokens.userFromBearer(`Bearer ${token}`))?.id).toBe(admin.id);
    expect((await db.apiToken.findUniqueOrThrow({ where: { id: row.id } })).lastUsedAt).toBeInstanceOf(Date);
  });

  test("wrong, missing, malformed and revoked tokens identify nobody", async () => {
    const admin = await makeUser("ADMIN");
    const { token, row } = await tokens.createApiToken(admin, "vps");
    for (const header of [null, "", "Bearer", "Bearer shk_wrong", `Basic ${token}`, token]) expect(await tokens.userFromBearer(header)).toBeNull();
    await tokens.revokeApiToken(admin, row.id);
    expect(await tokens.userFromBearer(`Bearer ${token}`)).toBeNull();
  });

  test("a token stops working when its admin is deactivated or is no longer an admin", async () => {
    const admin = await makeUser("ADMIN");
    const { token } = await tokens.createApiToken(admin, "x");
    await db.user.update({ where: { id: admin.id }, data: { role: "STUDENT" } });
    expect(await tokens.userFromBearer(`Bearer ${token}`)).toBeNull();
    await db.user.update({ where: { id: admin.id }, data: { role: "ADMIN", active: false } });
    expect(await tokens.userFromBearer(`Bearer ${token}`)).toBeNull();
  });

  test("only admins can create, list or revoke tokens", async () => {
    const admin = await makeUser("ADMIN");
    const { row } = await tokens.createApiToken(admin, "x");
    for (const role of ["INSTRUCTOR", "STUDENT"] as const) {
      const user = await makeUser(role);
      await expect(tokens.createApiToken(user, "mine")).rejects.toBeInstanceOf(ForbiddenError);
      await expect(tokens.listApiTokens(user)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(tokens.revokeApiToken(user, row.id)).rejects.toBeInstanceOf(ForbiddenError);
    }
  });
});

describe("board address (/api/packs/[lectureId]/board)", () => {
  const call = (lectureId: string, cookie?: string) =>
    boardRoute(new Request(`http://localhost:3000/api/packs/${lectureId}/board`, { headers: cookie ? { cookie } : {} }), { params: Promise.resolve({ lectureId }) });
  const cookieFor = async (userId: string) => `sh_session=${await createSession(userId)}`;

  test("a logged-in student gets the board HTML, sandboxed even when opened directly", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    const response = await call(s.lecture.id, await cookieFor(s.student.id));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(goodPack().board);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(response.headers.get("content-security-policy")).toBe("sandbox allow-scripts allow-popups");
    expect(response.headers.get("content-security-policy")).not.toContain("allow-same-origin");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  test("no login, a bad session or a deactivated account gets 401", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    expect((await call(s.lecture.id)).status).toBe(401);
    expect((await call(s.lecture.id, "sh_session=not-a-session")).status).toBe(401);
    const cookie = await cookieFor(s.student.id);
    await db.user.update({ where: { id: s.student.id }, data: { active: false } });
    expect((await call(s.lecture.id, cookie)).status).toBe(401);
  });

  test("a hidden lecture's board is refused to students but shown to staff", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    await db.lecture.update({ where: { id: s.lecture.id }, data: { published: false } });
    expect((await call(s.lecture.id, await cookieFor(s.student.id))).status).toBe(404);
    expect((await call(s.lecture.id, await cookieFor(s.admin.id))).status).toBe(200);
    expect((await call(s.lecture.id, await cookieFor(s.instructor.id))).status).toBe(200);
  });

  test("a lecture without a board, or an unknown lecture, gets 404", async () => {
    const s = await setup();
    const cookie = await cookieFor(s.student.id);
    expect((await call(s.lecture.id, cookie)).status).toBe(404);
    const rest: Partial<ReturnType<typeof goodPack>> = goodPack();
    delete rest.board;
    await packs.putPack(s.admin, s.lecture.id, rest, { partial: true });
    expect((await call(s.lecture.id, cookie)).status).toBe(404);
    expect((await call("no-such-lecture", cookie)).status).toBe(404);
  });
});

describe("revision mode", () => {
  async function twoLectures() {
    const s = await setup();
    const second = await content.saveLecture(s.admin, { courseId: s.course.id, number: 2, title: "Filters", published: true });
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    await packs.putPack(s.admin, second.id, goodPack());
    return { ...s, second };
  }

  test("revision mixes all quiz questions and only the due cards of the chosen lectures", async () => {
    const s = await twoLectures();
    const pack = goodPack();
    const cards = (await packs.getPack(s.student, s.lecture.id))!.flashcards!;
    await packs.reviewCard(s.student, s.lecture.id, cards[0].id, "good"); // not due any more
    const items = await packs.revisionItems(s.student, s.course.id, [s.lecture.id, s.second.id]);
    const quiz = items.filter((i) => i.kind === "quiz");
    const due = items.filter((i) => i.kind === "card");
    expect(quiz).toHaveLength(pack.quiz.length * 2);
    expect(due).toHaveLength(pack.flashcards.length * 2 - 1);
    expect(due.some((i) => i.kind === "card" && i.lectureId === s.lecture.id && i.card.id === cards[0].id)).toBe(false);
    expect(new Set(items.map((i) => i.lectureId))).toEqual(new Set([s.lecture.id, s.second.id]));
    expect(items[0].lectureLabel).toMatch(/^(1|2)\. /);
    const onlyOne = await packs.revisionItems(s.student, s.course.id, [s.second.id]);
    expect(onlyOne.every((i) => i.lectureId === s.second.id)).toBe(true);
  });

  test("lectures of another course, hidden lectures and lectures without a pack are ignored", async () => {
    const s = await twoLectures();
    const otherCourse = await makeCourse();
    const foreign = await content.saveLecture(s.admin, { courseId: otherCourse.id, number: 1, title: "Foreign", published: true });
    await packs.putPack(s.admin, foreign.id, goodPack());
    const empty = await content.saveLecture(s.admin, { courseId: s.course.id, number: 3, title: "No pack", published: true });
    await db.lecture.update({ where: { id: s.second.id }, data: { published: false } });
    const items = await packs.revisionItems(s.student, s.course.id, [s.lecture.id, s.second.id, foreign.id, empty.id, "nope"]);
    expect(new Set(items.map((i) => i.lectureId))).toEqual(new Set([s.lecture.id]));
  });
});
