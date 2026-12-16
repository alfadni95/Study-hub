import { describe, expect, test } from "vitest";
import { validatePack } from "@/lib/pack";

const q = (i: number, extra: object = {}) => ({
  question: `Question ${i}?`,
  options: ["a", "b", "c", "d"],
  answer: 2,
  explanation: "Because.",
  difficulty: "medium",
  source: { page: 3 },
  ...extra,
});
const card = (i: number, extra: object = {}) => ({ front: `Front ${i}`, back: `Back ${i}`, source: { page: 2 }, ...extra });
export const goodPack = () => ({
  objectives: ["Explain sampling", "Derive the Nyquist rate", "Identify aliasing"],
  summary: "Sampling turns a continuous signal into samples. Sample at least twice the highest frequency to avoid aliasing.",
  board: "<!doctype html><html><body><h1>Sampling</h1><script>document.body.dataset.ok = 1</script></body></html>",
  quiz: Array.from({ length: 10 }, (_, i) => q(i)),
  flashcards: Array.from({ length: 20 }, (_, i) => card(i)),
});
const errorsOf = (input: unknown, partial = false) => {
  const result = validatePack(input, { partial });
  return result.ok ? [] : result.errors;
};

describe("a valid pack", () => {
  test("is accepted and every question and card gets a stable id", () => {
    const result = validatePack(goodPack());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pack.quiz).toHaveLength(10);
    expect(result.pack.quiz![0].id).toMatch(/^[0-9a-f]{12}$/);
    expect(new Set(result.pack.flashcards!.map((c) => c.id)).size).toBe(20);
    const again = validatePack(goodPack());
    expect(again.ok && again.pack.quiz![0].id).toBe(result.pack.quiz![0].id);
  });

  test("thin slides: fewer items are fine (down to 3 questions and 5 cards)", () => {
    const pack = { ...goodPack(), quiz: goodPack().quiz.slice(0, 3), flashcards: goodPack().flashcards.slice(0, 5) };
    expect(errorsOf(pack)).toEqual([]);
  });

  test("a partial update may carry only some parts", () => {
    expect(errorsOf({ summary: "Short and correct." }, true)).toEqual([]);
    expect(errorsOf({ summary: "Short and correct." }, false)).toContain("objectives: this part is missing");
  });
});

describe("an invalid pack is rejected with messages a person can act on", () => {
  test("summary longer than 80 words", () => {
    const summary = Array.from({ length: 81 }, () => "word").join(" ");
    expect(errorsOf({ ...goodPack(), summary })).toEqual(["summary: must be at most 80 words (it has 81)"]);
  });
  test("an 80-word summary is accepted; an empty one is not", () => {
    expect(errorsOf({ ...goodPack(), summary: Array.from({ length: 80 }, () => "w").join(" ") })).toEqual([]);
    expect(errorsOf({ ...goodPack(), summary: "  " })).toEqual(["summary: must not be empty"]);
  });
  test("objectives: 3 to 6 short bullets", () => {
    expect(errorsOf({ ...goodPack(), objectives: ["one", "two"] })).toEqual(["objectives: must have 3 to 6 items (it has 2)"]);
    expect(errorsOf({ ...goodPack(), objectives: Array.from({ length: 7 }, (_, i) => `o${i}`) })).toEqual(["objectives: must have 3 to 6 items (it has 7)"]);
    expect(errorsOf({ ...goodPack(), objectives: ["ok", "", "fine"] })).toEqual(["objectives[2]: must not be empty"]);
    expect(errorsOf({ ...goodPack(), objectives: "Explain things" })).toEqual(["objectives: must be a list"]);
  });
  test("quiz: answer out of range, wrong number of options, bad difficulty, missing page", () => {
    const quiz = goodPack().quiz;
    quiz[1] = q(1, { answer: 4 });
    quiz[2] = q(2, { options: ["a", "b", "c"] });
    quiz[3] = q(3, { difficulty: "impossible" });
    quiz[4] = q(4, { source: {} });
    quiz[5] = q(5, { explanation: "" });
    quiz[6] = q(6, { options: ["same", "same", "c", "d"] });
    expect(errorsOf({ ...goodPack(), quiz })).toEqual([
      "quiz[2].answer: must be a whole number from 0 to 3 (got 4)",
      "quiz[3].options: must have exactly 4 options (it has 3)",
      "quiz[4].difficulty: must be easy, medium or hard (got \"impossible\")",
      "quiz[5].source.page: must be the slide/page number the question came from (a whole number from 1)",
      "quiz[6].explanation: must not be empty",
      "quiz[7].options: two options are the same (\"same\")",
    ]);
  });
  test("quiz and flashcards: too many, too few, duplicates", () => {
    expect(errorsOf({ ...goodPack(), quiz: Array.from({ length: 16 }, (_, i) => q(i)) })).toEqual(["quiz: must have 3 to 15 questions (it has 16)"]);
    expect(errorsOf({ ...goodPack(), quiz: [q(1), q(2)] })).toEqual(["quiz: must have 3 to 15 questions (it has 2)"]);
    expect(errorsOf({ ...goodPack(), flashcards: Array.from({ length: 31 }, (_, i) => card(i)) })).toEqual(["flashcards: must have 5 to 30 cards (it has 31)"]);
    const quiz = goodPack().quiz;
    quiz[9] = q(0);
    expect(errorsOf({ ...goodPack(), quiz })).toEqual(["quiz[10].question: the same question appears twice"]);
    const flashcards = goodPack().flashcards;
    flashcards[4] = card(0, { source: { page: 0 } });
    expect(errorsOf({ ...goodPack(), flashcards })).toEqual([
      "flashcards[5].source.page: must be the slide/page number the card came from (a whole number from 1)",
      "flashcards[5].front: the same card appears twice",
    ]);
  });
  test("board: must be an HTML document without storage, cookies, or being huge", () => {
    expect(errorsOf({ ...goodPack(), board: "just some text" })).toEqual(["board: must be a complete HTML document (start with <!doctype html> or <html>)"]);
    expect(errorsOf({ ...goodPack(), board: "<html><script>localStorage.setItem('a',1)</script></html>" })).toEqual([
      "board: must not use localStorage, sessionStorage or cookies (they do not work inside the sandbox)",
    ]);
    expect(errorsOf({ ...goodPack(), board: `<html>${"x".repeat(1_600_000)}</html>` })).toEqual(["board: must be smaller than 1.5 MB (it is 1.6 MB)"]);
  });
  test("not an object, and unknown parts", () => {
    expect(errorsOf("nope")).toEqual(["the pack must be a JSON object with objectives, summary, board, quiz and flashcards"]);
    expect(errorsOf({ ...goodPack(), extras: 1 })).toEqual(["extras: unknown part (allowed: objectives, summary, board, quiz, flashcards, mindmap, explainer, generalSummary, translation, slideNotes)"]);
  });
  test("several problems are all reported together", () => {
    expect(errorsOf({ ...goodPack(), objectives: ["a"], summary: "" }).length).toBe(2);
  });
});
