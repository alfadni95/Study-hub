import { z } from "zod";
import type { ErrorReport, User } from "@/generated/prisma/client";
import { ForbiddenError } from "../auth";
import { db } from "../db";
import { type Flashcard, PACK_PARTS, type Pack, type PackResult, type QuizItem, type SlideNotes, type Translation, validatePack } from "../pack";
import { deleteStoredFiles } from "../files";
import { shortTitle } from "../lectureTitle";
import { isAdmin } from "../permissions";
import { NotFoundError, assertCanManage, canManage, getLecture } from "./content";
import { indexLecture } from "../search";

type Actor = Pick<User, "id" | "role">;

export class PackInvalidError extends Error {
  constructor(public errors: string[]) {
    super(`The study pack was rejected: ${errors.join("; ")}`);
    this.name = "PackInvalidError";
  }
}

async function lectureForStaff(actor: Actor, lectureId: string) {
  const lecture = await db.lecture.findUnique({ where: { id: lectureId } });
  if (!lecture) throw new NotFoundError();
  await assertCanManage(actor, lecture.courseId);
  return lecture;
}

// ---- storing ----

/** Slide notes must belong to a document of this lecture: their page numbers mean nothing elsewhere. */
async function checkSlideNotesDocument(lectureId: string, result: PackResult): Promise<PackResult> {
  if (!result.ok || !result.pack.slideNotes) return result;
  const document = await db.resource.findFirst({ where: { id: result.pack.slideNotes.resourceId, lectureId, kind: "DOCUMENT" }, select: { id: true } });
  return document ? result : { ok: false, errors: ["slideNotes.resourceId: must be a document of this lecture"] };
}

/**
 * Validates and stores a pack. With `partial` only the given parts are replaced.
 * The lecture becomes READY once all five parts exist. An invalid pack stores nothing; if the
 * lecture has no published pack yet it is marked FAILED with the reason.
 */
export async function putPack(
  actor: Actor,
  lectureId: string,
  input: unknown,
  options: { partial?: boolean; dryRun?: boolean; manual?: boolean } = {},
): Promise<void> {
  const lecture = await lectureForStaff(actor, lectureId);
  const result = await checkSlideNotesDocument(lectureId, validatePack(input, { partial: options.partial }));
  if (!result.ok) {
    // FAILED tells the admin that Claude's upload was refused; a paste in the site shows its error on the spot.
    if (!options.dryRun && !options.manual && lecture.packStatus !== "READY") {
      await db.lecture.update({ where: { id: lectureId }, data: { packStatus: "FAILED", packError: result.errors.join("\n").slice(0, 2000) } });
    }
    throw new PackInvalidError(result.errors);
  }
  if (options.dryRun) return;
  const { pack } = result;
  const fields = {
    ...(pack.objectives ? { objectives: JSON.stringify(pack.objectives) } : {}),
    ...(pack.summary ? { summary: pack.summary } : {}),
    ...(pack.board ? { boardHtml: pack.board } : {}),
    ...(pack.quiz ? { quiz: JSON.stringify(pack.quiz) } : {}),
    ...(pack.flashcards ? { flashcards: JSON.stringify(pack.flashcards) } : {}),
    ...(pack.mindmap ? { mindmapHtml: pack.mindmap } : {}),
    ...(pack.explainer ? { explainerHtml: pack.explainer } : {}),
    ...(pack.generalSummary ? { generalSummary: pack.generalSummary } : {}),
    ...(pack.translation ? { translation: JSON.stringify(pack.translation) } : {}),
    ...(pack.slideNotes ? { slideNotes: JSON.stringify(pack.slideNotes) } : {}),
  };
  const stored = await db.studyPack.upsert({ where: { lectureId }, update: fields, create: { lectureId, ...fields } });
  if (pack.objectives || pack.summary || pack.generalSummary || pack.translation || pack.slideNotes) await indexLecture(lectureId);
  const complete = Boolean(stored.objectives && stored.summary && stored.boardHtml && stored.quiz && stored.flashcards);
  // A part pasted by staff does not mark the lecture as waiting for Claude (that is the "Generate
  // study pack" button's job); a partial upload from Claude does.
  const status = complete ? "READY" : options.manual ? lecture.packStatus : lecture.packStatus === "READY" ? "READY" : "PENDING";
  await db.lecture.update({ where: { id: lectureId }, data: { packStatus: status, packError: complete || !options.manual ? null : lecture.packError } });
}

export const PASTE_PARTS = ["board", "mindmap", "explainer", "quiz", "flashcards"] as const;
export type PastePart = (typeof PASTE_PARTS)[number];
/** Pasted parts that are whole HTML pages (the others are JSON). */
const HTML_PARTS: readonly PastePart[] = ["board", "mindmap", "explainer"];
/** Parts a pack can lose and stay READY. */
const OPTIONAL_PARTS: readonly PastePart[] = ["mindmap", "explainer"];

/**
 * Staff paste a board (HTML) or a quiz / flashcards (JSON, a list or `{ "quiz": [...] }`) in the
 * lecture's management page. Checked exactly like an upload from Claude; refused with readable reasons.
 */
export async function savePastedPart(actor: Actor, lectureId: string, part: PastePart, text: string): Promise<void> {
  await lectureForStaff(actor, lectureId);
  if (!PASTE_PARTS.includes(part)) throw new PackInvalidError([`${String(part)}: unknown part`]);
  if (!text.trim()) throw new PackInvalidError([`${part}: paste the content first`]);
  let value: unknown = text;
  if (!HTML_PARTS.includes(part)) {
    try {
      value = JSON.parse(text);
    } catch (error) {
      throw new PackInvalidError([`${part}: this is not valid JSON (${error instanceof Error ? error.message : "parse error"})`]);
    }
    if (value && typeof value === "object" && !Array.isArray(value) && part in value) value = (value as Record<string, unknown>)[part];
  }
  await putPack(actor, lectureId, { [part]: value }, { partial: true, manual: true });
}

const PART_COLUMN = { board: "boardHtml", mindmap: "mindmapHtml", explainer: "explainerHtml", quiz: "quiz", flashcards: "flashcards" } as const;

/** Whether anything is left in a pack row (an empty one is removed). */
type StoredParts = {
  objectives: string | null;
  summary: string | null;
  boardHtml: string | null;
  quiz: string | null;
  flashcards: string | null;
  mindmapHtml: string | null;
  explainerHtml: string | null;
  generalSummary: string | null;
  translation: string | null;
  slideNotes: string | null;
  infographicFileId: string | null;
};
const hasAnyPart = (p: StoredParts) =>
  [p.objectives, p.summary, p.boardHtml, p.quiz, p.flashcards, p.mindmapHtml, p.explainerHtml, p.generalSummary, p.translation, p.slideNotes, p.infographicFileId].some(Boolean);

/**
 * Removes the board, mind map, detailed explanation, quiz or flashcards of a lecture (pasted or
 * generated). A pack left with no parts is removed; a READY lecture that loses a required part goes
 * back to NONE (not "waiting for Claude"); losing an optional part (mind map, explanation) keeps it READY.
 */
export async function deletePackPart(actor: Actor, lectureId: string, part: PastePart): Promise<void> {
  const lecture = await lectureForStaff(actor, lectureId);
  if (!PASTE_PARTS.includes(part)) throw new PackInvalidError([`${String(part)}: unknown part`]);
  const pack = await db.studyPack.findUnique({ where: { lectureId } });
  if (!pack) return;
  const stored = await db.studyPack.update({ where: { lectureId }, data: { [PART_COLUMN[part]]: null } });
  if (!hasAnyPart(stored)) await db.studyPack.delete({ where: { lectureId } });
  if (lecture.packStatus === "READY" && !OPTIONAL_PARTS.includes(part)) await db.lecture.update({ where: { id: lectureId }, data: { packStatus: "NONE" } });
}

/** Largest infographic image accepted. */
export const INFOGRAPHIC_MAX_BYTES = 8 * 1024 * 1024;

/**
 * Makes an already stored image the lecture's infographic. The previous image file is deleted. The
 * pack's status does not change: the infographic is optional.
 */
export async function setInfographic(actor: Actor, lectureId: string, fileId: string): Promise<void> {
  await lectureForStaff(actor, lectureId);
  const previous = (await db.studyPack.findUnique({ where: { lectureId }, select: { infographicFileId: true } }))?.infographicFileId;
  await db.studyPack.upsert({ where: { lectureId }, update: { infographicFileId: fileId }, create: { lectureId, infographicFileId: fileId } });
  if (previous && previous !== fileId) await deleteStoredFiles([previous]);
}

/** Removes the lecture's infographic and its file. */
export async function deleteInfographic(actor: Actor, lectureId: string): Promise<void> {
  await lectureForStaff(actor, lectureId);
  const pack = await db.studyPack.findUnique({ where: { lectureId } });
  if (!pack?.infographicFileId) return;
  const stored = await db.studyPack.update({ where: { lectureId }, data: { infographicFileId: null } });
  if (!hasAnyPart(stored)) await db.studyPack.delete({ where: { lectureId } });
  await deleteStoredFiles([pack.infographicFileId]);
}

/** The pasteable parts as text to edit (empty when missing); ids are left out, they come from the text. */
export async function pastedParts(actor: Actor, lectureId: string): Promise<Record<PastePart, string>> {
  await lectureForStaff(actor, lectureId);
  const pack = await db.studyPack.findUnique({ where: { lectureId } });
  const withoutIds = (items: { id: string }[] | null) =>
    items ? JSON.stringify(items.map((item) => Object.fromEntries(Object.entries(item).filter(([key]) => key !== "id"))), null, 2) : "";
  return {
    board: pack?.boardHtml ?? "",
    mindmap: pack?.mindmapHtml ?? "",
    explainer: pack?.explainerHtml ?? "",
    quiz: withoutIds(parse<QuizItem[]>(pack?.quiz ?? null)),
    flashcards: withoutIds(parse<Flashcard[]>(pack?.flashcards ?? null)),
  };
}

export async function setPackStatus(actor: Actor, lectureId: string, status: "NONE" | "PENDING" | "FAILED", error?: string): Promise<void> {
  await lectureForStaff(actor, lectureId);
  await db.lecture.update({ where: { id: lectureId }, data: { packStatus: status, packError: status === "FAILED" ? (error ?? "").slice(0, 2000) || null : null } });
}

/** Lectures waiting for a study pack, among the courses this person manages. */
export async function pendingLectures(actor: Actor) {
  if (actor.role === "STUDENT") return [];
  const rows = await db.lecture.findMany({
    where: { packStatus: "PENDING", ...(isAdmin(actor) ? {} : { course: { instructors: { some: { userId: actor.id } } } }) },
    orderBy: { createdAt: "asc" },
    include: { course: { select: { id: true, code: true, title: true } }, resources: { where: { kind: "DOCUMENT" }, orderBy: { position: "asc" } } },
  });
  return rows.map((lecture) => ({
    id: lecture.id,
    number: lecture.number,
    title: lecture.title,
    course: lecture.course,
    documents: lecture.resources.map((r) => ({ id: r.id, label: r.label, status: r.status, hasPdf: Boolean(r.pdfFileId) })),
  }));
}

// ---- reading ----

export type PackView = {
  objectives: string[] | null;
  summary: string | null;
  hasBoard: boolean;
  quiz: QuizItem[] | null;
  flashcards: Flashcard[] | null;
  hasMindmap: boolean;
  /** Whether there is a detailed explanation («الشرح المفصّل»; its HTML is fetched separately). */
  hasExplainer: boolean;
  /** The revision sheet («ملخص عام»): `## ` headings, `- ` bullets, `$...$` maths. */
  generalSummary: string | null;
  /** The overview and general summary in the language that is not the slides'. */
  translation: Translation | null;
  /** Arabic translation and explanation of each slide of one document (`resourceId`), in page order. */
  slideNotes: SlideNotes | null;
  /** The infographic image (served by /api/files/<fileId>). */
  infographic: { fileId: string; size: number } | null;
};

const parse = <T>(text: string | null): T | null => (text ? (JSON.parse(text) as T) : null);

/** How many questions and flashcards each lecture has, for a list already limited to lectures the user may see. */
export async function packCounts(lectureIds: string[]): Promise<Record<string, { quiz: number; flashcards: number }>> {
  const packs = await db.studyPack.findMany({ where: { lectureId: { in: lectureIds } }, select: { lectureId: true, quiz: true, flashcards: true } });
  return Object.fromEntries(
    packs.map((pack) => [pack.lectureId, { quiz: parse<QuizItem[]>(pack.quiz)?.length ?? 0, flashcards: parse<Flashcard[]>(pack.flashcards)?.length ?? 0 }]),
  );
}

/** The pack as shown to a viewer (the board's HTML is fetched separately). Null if there is none or the lecture is hidden. */
export async function getPack(user: Actor, lectureId: string): Promise<PackView | null> {
  if (!(await getLecture(lectureId, user))) return null;
  const pack = await db.studyPack.findUnique({ where: { lectureId }, include: { infographic: { select: { id: true, size: true } } } });
  if (!pack) return null;
  return {
    objectives: parse<string[]>(pack.objectives),
    summary: pack.summary,
    hasBoard: Boolean(pack.boardHtml),
    quiz: parse<QuizItem[]>(pack.quiz),
    flashcards: parse<Flashcard[]>(pack.flashcards),
    hasMindmap: Boolean(pack.mindmapHtml),
    hasExplainer: Boolean(pack.explainerHtml),
    generalSummary: pack.generalSummary,
    translation: parse<Translation>(pack.translation),
    slideNotes: parse<SlideNotes>(pack.slideNotes),
    infographic: pack.infographic ? { fileId: pack.infographic.id, size: Number(pack.infographic.size) } : null,
  };
}

/** The whole pack in upload format (for the admin API: checking reports, regenerating a part). */
export async function getPackRaw(actor: Actor, lectureId: string): Promise<Pack & { infographic?: string }> {
  await lectureForStaff(actor, lectureId);
  const pack = await db.studyPack.findUnique({ where: { lectureId } });
  if (!pack) throw new NotFoundError();
  return {
    objectives: parse<string[]>(pack.objectives) ?? undefined,
    summary: pack.summary ?? undefined,
    board: pack.boardHtml ?? undefined,
    quiz: parse<QuizItem[]>(pack.quiz) ?? undefined,
    flashcards: parse<Flashcard[]>(pack.flashcards) ?? undefined,
    mindmap: pack.mindmapHtml ?? undefined,
    explainer: pack.explainerHtml ?? undefined,
    generalSummary: pack.generalSummary ?? undefined,
    translation: parse<Translation>(pack.translation) ?? undefined,
    slideNotes: parse<SlideNotes>(pack.slideNotes) ?? undefined,
    // Read only: where the image is (it is replaced with its own upload, not with the pack).
    infographic: pack.infographicFileId ? `/api/files/${pack.infographicFileId}` : undefined,
  };
}

export async function getBoardHtml(user: Actor, lectureId: string): Promise<string> {
  if (!(await getLecture(lectureId, user))) throw new NotFoundError();
  const pack = await db.studyPack.findUnique({ where: { lectureId }, select: { boardHtml: true } });
  if (!pack?.boardHtml) throw new NotFoundError();
  return pack.boardHtml;
}

export async function getMindmapHtml(user: Actor, lectureId: string): Promise<string> {
  if (!(await getLecture(lectureId, user))) throw new NotFoundError();
  const pack = await db.studyPack.findUnique({ where: { lectureId }, select: { mindmapHtml: true } });
  if (!pack?.mindmapHtml) throw new NotFoundError();
  return pack.mindmapHtml;
}

export async function getExplainerHtml(user: Actor, lectureId: string): Promise<string> {
  if (!(await getLecture(lectureId, user))) throw new NotFoundError();
  const pack = await db.studyPack.findUnique({ where: { lectureId }, select: { explainerHtml: true } });
  if (!pack?.explainerHtml) throw new NotFoundError();
  return pack.explainerHtml;
}

// ---- quiz ----

/** Scores the given answers ({ questionId: chosenOption }) against the stored quiz and saves the attempt. */
export async function saveQuizAttempt(user: Actor, lectureId: string, answers: Record<string, number>) {
  const quiz = (await getPack(user, lectureId))?.quiz;
  if (!quiz) throw new NotFoundError();
  const answered = quiz.filter((item) => Number.isInteger(answers[item.id]));
  if (answered.length === 0) throw new Error("No answers were given.");
  const wrongIds = answered.filter((item) => answers[item.id] !== item.answer).map((item) => item.id);
  const attempt = await db.quizAttempt.create({
    data: { userId: user.id, lectureId, score: answered.length - wrongIds.length, total: answered.length, wrongIds: JSON.stringify(wrongIds) },
  });
  return { score: attempt.score, total: attempt.total, wrongIds };
}

export async function lastQuizAttempt(user: Actor, lectureId: string) {
  const attempt = await db.quizAttempt.findFirst({ where: { userId: user.id, lectureId }, orderBy: { createdAt: "desc" } });
  return attempt ? { score: attempt.score, total: attempt.total, wrongIds: JSON.parse(attempt.wrongIds) as string[], at: attempt.createdAt } : null;
}

// ---- flashcards: Leitner boxes ----

const DAY = 86_400_000;
/** Days until a card is shown again after "Got it", by the box it moves into (box 5 repeats monthly). */
const INTERVAL_DAYS: Record<number, number> = { 2: 1, 3: 3, 4: 7, 5: 14 };

/** Cards to study now (new or due) and how many are scheduled for later. */
export async function flashcardQueue(user: Actor, lectureId: string, now = new Date()) {
  const cards = (await getPack(user, lectureId))?.flashcards ?? [];
  const states = await db.flashcardState.findMany({ where: { userId: user.id, lectureId } });
  const byId = new Map(states.map((state) => [state.cardId, state]));
  const due = cards.filter((card) => (byId.get(card.id)?.dueAt.getTime() ?? 0) <= now.getTime());
  return { cards, due, boxes: Object.fromEntries(states.map((state) => [state.cardId, state.box])) as Record<string, number> };
}

export async function reviewCard(user: Actor, lectureId: string, cardId: string, answer: "again" | "good", now = new Date()) {
  const cards = (await getPack(user, lectureId))?.flashcards ?? [];
  if (!cards.some((card) => card.id === cardId)) throw new NotFoundError();
  const key = { userId_lectureId_cardId: { userId: user.id, lectureId, cardId } };
  const current = (await db.flashcardState.findUnique({ where: key }))?.box ?? 1;
  const box = answer === "again" ? 1 : Math.min(5, current + 1);
  const days = answer === "again" ? 0 : current === 5 ? 30 : INTERVAL_DAYS[box];
  const dueAt = new Date(now.getTime() + days * DAY);
  await db.flashcardState.upsert({ where: key, update: { box, dueAt }, create: { userId: user.id, lectureId, cardId, box, dueAt } });
  return { box, dueAt };
}

// ---- error reports ----

export const REPORT_PARTS = ["OBJECTIVES", "SUMMARY", "BOARD", "QUIZ", "FLASHCARD", "INFOGRAPHIC", "MINDMAP", "EXPLAINER", "GENERAL_SUMMARY", "SLIDE_NOTE"] as const;
const reportInput = z.object({
  lectureId: z.string().min(1),
  part: z.enum(REPORT_PARTS),
  itemId: z.string().max(40).nullable().optional(),
  message: z.string().trim().min(1).max(2000),
});

/** "title — explanation" of the slide a report is about (`itemId` = its page number). */
function slideExcerpt(notes: SlideNotes | null, itemId: string | null | undefined): string | null {
  const note = notes?.slides.find((slide) => String(slide.page) === itemId);
  return note ? `${note.title} — ${note.explanation}` : null;
}

export async function createReport(user: Actor, input: z.input<typeof reportInput>): Promise<ErrorReport> {
  const data = reportInput.parse(input);
  const pack = await getPack(user, data.lectureId);
  if (!pack) throw new NotFoundError();
  // Keep what the item said, so the report still makes sense after the pack is regenerated. For the
  // overview and the general summary, `itemId` is the translation's language when the student was
  // reading the translation.
  const version = data.itemId && data.itemId === pack.translation?.lang ? pack.translation : null;
  const excerpt =
    data.part === "QUIZ"
      ? pack.quiz?.find((item) => item.id === data.itemId)?.question
      : data.part === "FLASHCARD"
        ? pack.flashcards?.find((card) => card.id === data.itemId)?.front
        : data.part === "SUMMARY"
          ? (version ? version.summary : pack.summary)
          : data.part === "GENERAL_SUMMARY"
            ? (version ? version.generalSummary : pack.generalSummary)
            : data.part === "SLIDE_NOTE"
              ? slideExcerpt(pack.slideNotes, data.itemId)
              : null;
  return db.errorReport.create({
    data: { userId: user.id, lectureId: data.lectureId, part: data.part, itemId: data.itemId ?? null, excerpt: excerpt?.slice(0, 500) ?? null, message: data.message },
  });
}

type ReportStatus = "OPEN" | "RESOLVED" | "DISMISSED" | "ALL";
const reportWhere = (actor: Actor, status: ReportStatus) => ({
  ...(status === "ALL" ? {} : { status }),
  ...(isAdmin(actor) ? {} : { lecture: { course: { instructors: { some: { userId: actor.id } } } } }),
});

/** Open reports oldest first (the work queue); other lists newest first. At most 200 are listed. */
export async function listReports(actor: Actor, status: ReportStatus = "OPEN") {
  if (actor.role === "STUDENT") return [];
  return db.errorReport.findMany({
    where: reportWhere(actor, status),
    orderBy: { createdAt: status === "OPEN" ? "asc" : "desc" },
    take: 200,
    include: {
      user: { select: { name: true } },
      lecture: { select: { id: true, number: true, title: true, course: { select: { code: true } } } },
    },
  });
}

const resolveInput = z.object({ status: z.enum(["RESOLVED", "DISMISSED"]), resolution: z.string().trim().max(2000).optional() });

export async function countReports(actor: Actor, status: ReportStatus = "OPEN"): Promise<number> {
  if (actor.role === "STUDENT") return 0;
  return db.errorReport.count({ where: reportWhere(actor, status) });
}

export async function resolveReport(actor: Actor, reportId: string, input: z.input<typeof resolveInput>): Promise<void> {
  const data = resolveInput.parse(input);
  const report = await db.errorReport.findUnique({ where: { id: reportId }, include: { lecture: { select: { courseId: true } } } });
  if (!report) throw new NotFoundError();
  if (!(await canManage(actor, report.lecture.courseId))) throw new ForbiddenError();
  await db.errorReport.update({ where: { id: reportId }, data: { status: data.status, resolution: data.resolution || null, resolvedAt: new Date() } });
}

export { PACK_PARTS };

// ---- revision mode ----

export type RevisionItem =
  | { kind: "quiz"; lectureId: string; lectureLabel: string; item: QuizItem }
  | { kind: "card"; lectureId: string; lectureLabel: string; card: Flashcard };

/**
 * One mixed session for the week before an exam: every quiz question of the chosen lectures and
 * their flashcards that are due now, shuffled together. Only visible lectures of this course count.
 */
export async function revisionItems(user: Actor, courseId: string, lectureIds: string[], now = new Date()): Promise<RevisionItem[]> {
  const lectures = await db.lecture.findMany({ where: { id: { in: lectureIds }, courseId }, select: { id: true, number: true, title: true }, orderBy: { number: "asc" } });
  const items: RevisionItem[] = [];
  for (const lecture of lectures) {
    const pack = await getPack(user, lecture.id); // null when hidden from this user or without a pack
    if (!pack) continue;
    const lectureLabel = `${lecture.number}. ${shortTitle(lecture.title, lecture.number)}`;
    for (const item of pack.quiz ?? []) items.push({ kind: "quiz", lectureId: lecture.id, lectureLabel, item });
    for (const card of (await flashcardQueue(user, lecture.id, now)).due) items.push({ kind: "card", lectureId: lecture.id, lectureLabel, card });
  }
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
