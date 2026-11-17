import { describe, expect, test } from "vitest";
import { parsePostText } from "@/lib/postFormat";

const kinds = (text: string) => parsePostText(text).map((t) => t.kind);
const only = (text: string) => {
  const tokens = parsePostText(text).filter((t) => t.kind !== "text");
  expect(tokens).toHaveLength(1);
  return tokens[0];
};

describe("time and page links", () => {
  test("12:34 and 1:02:03 become times in seconds", () => {
    expect(only("look at 12:34 please")).toEqual({ kind: "time", value: "12:34", seconds: 754 });
    expect(only("at 1:02:03")).toEqual({ kind: "time", value: "1:02:03", seconds: 3723 });
    expect(only("0:05")).toEqual({ kind: "time", value: "0:05", seconds: 5 });
  });

  test("things that only look like times stay plain text", () => {
    for (const text of ["12:75", "2026-11-17", "ratio 3:1", "a12:34", "12:345", "10:30:99"]) expect(kinds(text)).toEqual(["text"]);
  });

  test("p.14, p. 14, ص14 and ص 14 become pages", () => {
    for (const text of ["p.14", "see p. 14", "ص14", "انظر ص 14"]) expect(only(text)).toMatchObject({ kind: "page", page: 14 });
    expect(kinds("help.14")).toEqual(["text"]);
    expect(kinds("p.0")).toEqual(["text"]);
  });
});

describe("formatting", () => {
  test("bold, italic, code and maths", () => {
    expect(parsePostText("**bold** and *it* and `x+1` and $a^2$")).toEqual([
      { kind: "bold", value: "bold" },
      { kind: "text", value: " and " },
      { kind: "italic", value: "it" },
      { kind: "text", value: " and " },
      { kind: "code", value: "x+1" },
      { kind: "text", value: " and " },
      { kind: "math", value: "a^2" },
    ]);
  });

  test("a time inside maths or code is not a link", () => {
    expect(kinds("$12:34$")).toEqual(["math"]);
    expect(kinds("`12:34`")).toEqual(["code"]);
  });

  test("unclosed markers and HTML stay as text", () => {
    expect(parsePostText("**not closed")).toEqual([{ kind: "text", value: "**not closed" }]);
    expect(parsePostText("<script>alert(1)</script>")).toEqual([{ kind: "text", value: "<script>alert(1)</script>" }]);
  });

  test("a newline is a break", () => {
    expect(parsePostText("one\ntwo")).toEqual([{ kind: "text", value: "one" }, { kind: "break" }, { kind: "text", value: "two" }]);
  });
});
