import { describe, expect, test } from "vitest";
import { shortTitle } from "@/lib/lectureTitle";
import { CHANNELS, donePath, signalPath, signalPoints, signalY } from "@/lib/signal";

describe("signal: one point per lecture", () => {
  test("no lectures, one lecture and many lectures", () => {
    expect(signalPoints(0)).toEqual([]);
    expect(signalPoints(1)).toEqual([0.5]);
    const many = signalPoints(20);
    expect(many).toHaveLength(20);
    many.forEach((x, i) => {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(1);
      if (i > 0) expect(x).toBeGreaterThan(many[i - 1]);
    });
  });

  test("every channel stays inside its box, and no two channels are alike", () => {
    const shapes = new Set<string>();
    for (let channel = 0; channel < CHANNELS; channel++) {
      for (let i = 0; i <= 200; i++) {
        const y = signalY(channel, i / 200);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(100);
      }
      shapes.add(signalPath(channel, 0, 1));
    }
    expect(shapes.size).toBe(CHANNELS);
  });

  test("numbers in a path are always finite", () => {
    for (const count of [1, 2, 6, 20]) expect(donePath(3, Array(count).fill(true))).not.toMatch(/NaN|Infinity/);
  });
});

describe("signal: each lecture owns the stretch leading to its point", () => {
  const strokes = (path: string) => path.match(/M/g)?.length ?? 0;
  const lastX = (path: string) => Number(path.split(/[ML]/).at(-1)!.split(" ")[0]);

  test("nothing done draws nothing", () => {
    expect(donePath(1, [false, false, false])).toBe("");
    expect(donePath(1, [])).toBe("");
  });

  test("lectures done out of order fill only their own stretches", () => {
    expect(strokes(donePath(1, [true, false, true]))).toBe(2);
    expect(strokes(donePath(1, [true, true, false]))).toBe(1);
  });

  test("the line stops at the last done lecture, and runs to the end when all are done", () => {
    expect(lastX(donePath(1, [true, false, false]))).toBeCloseTo(signalPoints(3)[0] * 600, 0);
    expect(lastX(donePath(1, [true, true, true]))).toBe(600);
  });
});

describe("shortTitle: the lecture's number is shown next to the title, not again inside it", () => {
  test.each([
    ["Lecture 6 Stability", 6, "Stability"],
    ["Lecture 1 : Introduction to Classical and Modern Control", 1, "Introduction to Classical and Modern Control"],
    ["Lecture 5  Mathematical modeling", 5, "Mathematical modeling"],
    ["lecture 4 - Signals", 4, "Signals"],
    ["المحاضرة 2: التأخير", 2, "التأخير"],
  ])("%s", (title, number, expected) => expect(shortTitle(title, number)).toBe(expected));

  test.each([
    ["Lecture 3", 3],
    ["Lecture 2: Another lecture's number", 3],
    ["Lecture 12: Networks", 1],
    ["Sensing Elements", 5],
  ])("%s stays as stored", (title, number) => expect(shortTitle(title, number)).toBe(title));
});
