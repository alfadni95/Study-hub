import { createHash } from "node:crypto";

// The study pack of a lecture, as Claude Code uploads it. Validation is written by hand so
// every message tells the author exactly what to fix (item numbers start at 1).

export type QuizItem = {
  id: string;
  question: string;
  options: string[];
  answer: number;
  explanation: string;
  difficulty: "easy" | "medium" | "hard";
  source: { page: number };
};
export type Flashcard = { id: string; front: string; back: string; source: { page: number } };
/** The overview (and general summary) in the language that is not the slides'. */
export type Translation = { lang: "ar" | "en"; objectives: string[]; summary: string; generalSummary?: string };
/** One slide of the lecture's slides document, translated into Arabic and explained simply («ترجمة وشرح»). */
export type SlideNote = { page: number; title: string; translation?: string; explanation: string };
/** The slide notes of one document (`resourceId`), in page order. */
export type SlideNotes = { resourceId: string; slides: SlideNote[] };
export type Pack = {
  objectives?: string[];
  summary?: string;
  board?: string;
  quiz?: QuizItem[];
  flashcards?: Flashcard[];
  mindmap?: string;
  /** «الشرح المفصّل»: a long interactive HTML explanation of the lecture (sandboxed like the board). */
  explainer?: string;
  generalSummary?: string;
  translation?: Translation;
  slideNotes?: SlideNotes;
};

/** The five parts a complete (READY) pack has. */
export const REQUIRED_PARTS = ["objectives", "summary", "board", "quiz", "flashcards"] as const;
/**
 * Every part an upload may carry: the mind map, the detailed explanation, the general summary, the
 * translation and the slide notes are optional.
 * (The infographic is an image, uploaded on its own.)
 */
export const PACK_PARTS = [...REQUIRED_PARTS, "mindmap", "explainer", "generalSummary", "translation", "slideNotes"] as const;
export type PackPart = (typeof PACK_PARTS)[number];

export const LIMITS = {
  objectives: [3, 6],
  summaryWords: 80,
  generalSummaryWords: 900,
  quiz: [3, 15],
  flashcards: [5, 30],
  boardBytes: 1_500_000,
  /** The detailed explanation walks through every slide, with diagrams and pre-rendered maths: more room. */
  explainerBytes: 3_000_000,
  slideNotes: [1, 300],
  slideTitleChars: 150,
  slideTranslationWords: 300,
  slideExplanationWords: 150,
} as const;

const itemId = (text: string) => createHash("sha1").update(text.trim().toLowerCase()).digest("hex").slice(0, 12);
const isText = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const isPage = (value: unknown) => Number.isInteger(value) && (value as number) >= 1;
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});

const wordCount = (text: string) => text.trim().split(/\s+/).length;

function checkObjectives(value: unknown, at: string, errors: string[]): string[] | undefined {
  const [min, max] = LIMITS.objectives;
  if (!Array.isArray(value)) {
    errors.push(`${at}: must be a list`);
    return undefined;
  }
  if (value.length < min || value.length > max) {
    errors.push(`${at}: must have ${min} to ${max} items (it has ${value.length})`);
    return undefined;
  }
  value.forEach((item, i) => {
    if (!isText(item)) errors.push(`${at}[${i + 1}]: must not be empty`);
    else if (item.length > 300) errors.push(`${at}[${i + 1}]: must be a short bullet (at most 300 characters)`);
  });
  return value.filter(isText).map((item) => item.trim());
}

function checkSummary(value: unknown, at: string, errors: string[]): string | undefined {
  if (!isText(value)) {
    errors.push(`${at}: must not be empty`);
    return undefined;
  }
  const words = wordCount(value);
  if (words > LIMITS.summaryWords) errors.push(`${at}: must be at most ${LIMITS.summaryWords} words (it has ${words})`);
  return value.trim();
}

/** The general summary: plain text where `## ` lines are topic headings and `- ` lines bullets. */
function checkGeneralSummary(value: unknown, at: string, errors: string[]): string | undefined {
  if (!isText(value)) {
    errors.push(`${at}: must not be empty`);
    return undefined;
  }
  const words = wordCount(value);
  if (words > LIMITS.generalSummaryWords) errors.push(`${at}: must be at most ${LIMITS.generalSummaryWords} words (it has ${words})`);
  if (!/^## \S/m.test(value)) errors.push(`${at}: must have at least one topic heading (a line starting with "## ")`);
  return value.trim();
}

function checkTranslation(value: unknown, errors: string[]): Translation | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    errors.push("translation: must be an object with lang, objectives and summary");
    return undefined;
  }
  const data = value as Record<string, unknown>;
  const before = errors.length;
  if (data.lang !== "ar" && data.lang !== "en") errors.push('translation.lang: must be "ar" or "en"');
  const objectives = checkObjectives(data.objectives, "translation.objectives", errors);
  const summary = checkSummary(data.summary, "translation.summary", errors);
  const generalSummary = data.generalSummary === undefined ? undefined : checkGeneralSummary(data.generalSummary, "translation.generalSummary", errors);
  if (errors.length > before || !objectives || !summary) return undefined;
  return { lang: data.lang as Translation["lang"], objectives, summary, ...(generalSummary ? { generalSummary } : {}) };
}

/** Text of at most `max` words; `required` false lets it be left out (undefined). */
function checkWords(value: unknown, at: string, max: number, errors: string[], required = true): string | undefined {
  if (value === undefined && !required) return undefined;
  if (!isText(value)) {
    errors.push(`${at}: must not be empty`);
    return undefined;
  }
  const words = wordCount(value);
  if (words > max) errors.push(`${at}: must be at most ${max} words (it has ${words})`);
  return value.trim();
}

function checkSlideNotes(value: unknown, errors: string[]): SlideNotes | undefined {
  const data = record(value);
  if (Array.isArray(value) || !isText(data.resourceId) || !Array.isArray(data.slides)) {
    errors.push("slideNotes: must be an object with resourceId and slides");
    return undefined;
  }
  const [min, max] = LIMITS.slideNotes;
  if (data.slides.length < min || data.slides.length > max) {
    errors.push(`slideNotes.slides: must have ${min} to ${max} items (it has ${data.slides.length})`);
    return undefined;
  }
  const before = errors.length;
  const seen = new Set<number>();
  const slides = data.slides.map((raw, i): SlideNote => {
    const entry = record(raw);
    const at = `slideNotes.slides[${i}]`;
    if (!isPage(entry.page)) errors.push(`${at}.page: must be a whole number of at least 1`);
    else if (seen.has(entry.page as number)) errors.push(`${at}.page: page ${entry.page} appears twice`);
    else seen.add(entry.page as number);
    if (!isText(entry.title)) errors.push(`${at}.title: must not be empty`);
    else if (entry.title.trim().length > LIMITS.slideTitleChars) errors.push(`${at}.title: must be at most ${LIMITS.slideTitleChars} characters`);
    const translation = checkWords(entry.translation, `${at}.translation`, LIMITS.slideTranslationWords, errors, false);
    const explanation = checkWords(entry.explanation, `${at}.explanation`, LIMITS.slideExplanationWords, errors);
    return { page: entry.page as number, title: isText(entry.title) ? entry.title.trim() : "", ...(translation ? { translation } : {}), explanation: explanation ?? "" };
  });
  if (errors.length > before) return undefined;
  return { resourceId: data.resourceId.trim(), slides: slides.sort((a, b) => a.page - b.page) };
}

export type PackResult = { ok: true; pack: Pack } | { ok: false; errors: string[] };

/** Checks a pack (or, with `partial`, only the parts that are present) and returns clean data or a list of problems. */
export function validatePack(input: unknown, options: { partial?: boolean } = {}): PackResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, errors: ["the pack must be a JSON object with objectives, summary, board, quiz and flashcards"] };
  }
  const data = input as Record<string, unknown>;
  const errors: string[] = [];
  const pack: Pack = {};

  for (const key of Object.keys(data)) {
    if (!(PACK_PARTS as readonly string[]).includes(key)) errors.push(`${key}: unknown part (allowed: ${PACK_PARTS.join(", ")})`);
  }
  for (const part of REQUIRED_PARTS) {
    if (data[part] === undefined && !options.partial) errors.push(`${part}: this part is missing`);
  }

  if (data.objectives !== undefined) pack.objectives = checkObjectives(data.objectives, "objectives", errors);
  if (data.summary !== undefined) pack.summary = checkSummary(data.summary, "summary", errors);
  if (data.generalSummary !== undefined) pack.generalSummary = checkGeneralSummary(data.generalSummary, "generalSummary", errors);
  if (data.translation !== undefined) pack.translation = checkTranslation(data.translation, errors);
  if (data.slideNotes !== undefined) pack.slideNotes = checkSlideNotes(data.slideNotes, errors);

  // The board, the mind map and the detailed explanation are whole HTML pages shown in a sandboxed
  // frame: the same rules (the explanation may be larger).
  for (const part of ["board", "mindmap", "explainer"] as const) {
    const html = data[part];
    if (html === undefined) continue;
    if (!isText(html)) errors.push(`${part}: must not be empty`);
    else {
      const bytes = Buffer.byteLength(html);
      const limit = part === "explainer" ? LIMITS.explainerBytes : LIMITS.boardBytes;
      if (bytes > limit) errors.push(`${part}: must be smaller than ${limit / 1_000_000} MB (it is ${(bytes / 1_000_000).toFixed(1)} MB)`);
      else if (!/^\s*(<!doctype html|<html)/i.test(html)) errors.push(`${part}: must be a complete HTML document (start with <!doctype html> or <html>)`);
      else if (/\b(localStorage|sessionStorage)\b|document\.cookie/.test(html)) {
        errors.push(`${part}: must not use localStorage, sessionStorage or cookies (they do not work inside the sandbox)`);
      }
      pack[part] = html;
    }
  }

  if (data.quiz !== undefined) {
    const [min, max] = LIMITS.quiz;
    if (!Array.isArray(data.quiz)) errors.push("quiz: must be a list of questions");
    else if (data.quiz.length < min || data.quiz.length > max) errors.push(`quiz: must have ${min} to ${max} questions (it has ${data.quiz.length})`);
    else {
      const seen = new Set<string>();
      pack.quiz = data.quiz.map((raw, i) => {
        const at = `quiz[${i + 1}]`;
        const item = record(raw);
        if (!isText(item.question)) errors.push(`${at}.question: must not be empty`);
        const options = Array.isArray(item.options) ? item.options : [];
        if (options.length !== 4) errors.push(`${at}.options: must have exactly 4 options (it has ${options.length})`);
        else if (!options.every(isText)) errors.push(`${at}.options: every option must have text`);
        else {
          const repeated = options.find((option, index) => options.findIndex((o) => String(o).trim() === String(option).trim()) !== index);
          if (repeated !== undefined) errors.push(`${at}.options: two options are the same ("${String(repeated).trim()}")`);
        }
        if (!Number.isInteger(item.answer) || (item.answer as number) < 0 || (item.answer as number) > 3) {
          errors.push(`${at}.answer: must be a whole number from 0 to 3 (got ${JSON.stringify(item.answer)})`);
        }
        if (!isText(item.explanation)) errors.push(`${at}.explanation: must not be empty`);
        if (!["easy", "medium", "hard"].includes(item.difficulty as string)) {
          errors.push(`${at}.difficulty: must be easy, medium or hard (got ${JSON.stringify(item.difficulty)})`);
        }
        const page = record(item.source).page;
        if (!isPage(page)) errors.push(`${at}.source.page: must be the slide/page number the question came from (a whole number from 1)`);
        const id = itemId(String(item.question ?? ""));
        if (isText(item.question) && seen.has(id)) errors.push(`${at}.question: the same question appears twice`);
        seen.add(id);
        return {
          id,
          question: String(item.question ?? "").trim(),
          options: options.map((option) => String(option).trim()),
          answer: item.answer as number,
          explanation: String(item.explanation ?? "").trim(),
          difficulty: item.difficulty as QuizItem["difficulty"],
          source: { page: page as number },
        };
      });
    }
  }

  if (data.flashcards !== undefined) {
    const [min, max] = LIMITS.flashcards;
    if (!Array.isArray(data.flashcards)) errors.push("flashcards: must be a list of cards");
    else if (data.flashcards.length < min || data.flashcards.length > max) errors.push(`flashcards: must have ${min} to ${max} cards (it has ${data.flashcards.length})`);
    else {
      const seen = new Set<string>();
      pack.flashcards = data.flashcards.map((raw, i) => {
        const at = `flashcards[${i + 1}]`;
        const item = record(raw);
        if (!isText(item.front)) errors.push(`${at}.front: must not be empty`);
        if (!isText(item.back)) errors.push(`${at}.back: must not be empty`);
        const page = record(item.source).page;
        if (!isPage(page)) errors.push(`${at}.source.page: must be the slide/page number the card came from (a whole number from 1)`);
        const id = itemId(String(item.front ?? ""));
        if (isText(item.front) && seen.has(id)) errors.push(`${at}.front: the same card appears twice`);
        seen.add(id);
        return { id, front: String(item.front ?? "").trim(), back: String(item.back ?? "").trim(), source: { page: page as number } };
      });
    }
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, pack };
}
