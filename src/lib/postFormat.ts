// The small formatting language of discussion posts. The result is rendered by React, so no
// user text ever becomes HTML (only KaTeX output for maths does, as in notes).

export type Token =
  | { kind: "text" | "bold" | "italic" | "code" | "math"; value: string }
  | { kind: "time"; value: string; seconds: number }
  | { kind: "page"; value: string; page: number }
  | { kind: "break" };

// Code and maths first, so a time inside them is not a link; ** before *.
const INLINE = /(`[^`\n]+`|\$[^$\n]+\$|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/;
// 12:34 or 1:02:03 not glued to other letters, digits, ':' or '.'; p.14 / p. 14 / ص14 / ص 14.
const LINKS = /(?<![\p{L}\p{N}:.\-])(\d{1,2}:[0-5]\d(?::[0-5]\d)?)(?![\p{L}\p{N}:])|(?<![\p{L}\p{N}])((?:p\.\s?|ص\s?)(\d{1,4}))(?!\d)/u;

function links(text: string, out: Token[]): void {
  let rest = text;
  for (let match = LINKS.exec(rest); match; match = LINKS.exec(rest)) {
    const before = rest.slice(0, match.index);
    const [whole, time, page, pageNumber] = match;
    if (time) {
      const parts = time.split(":").map(Number);
      const seconds = parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
      push(out, { kind: "text", value: before });
      out.push({ kind: "time", value: time, seconds });
    } else if (page && Number(pageNumber) >= 1) {
      push(out, { kind: "text", value: before });
      out.push({ kind: "page", value: page, page: Number(pageNumber) });
    } else {
      push(out, { kind: "text", value: before + whole });
    }
    rest = rest.slice(match.index + whole.length);
  }
  push(out, { kind: "text", value: rest });
}

/** Adds a text token, joining it to a text token just before it. */
function push(out: Token[], token: { kind: "text"; value: string }): void {
  if (!token.value) return;
  const last = out[out.length - 1];
  if (last?.kind === "text") last.value += token.value;
  else out.push(token);
}

export function parsePostText(text: string): Token[] {
  const out: Token[] = [];
  text.split("\n").forEach((line, index) => {
    if (index > 0) out.push({ kind: "break" });
    for (const part of line.split(INLINE)) {
      if (!part) continue;
      if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) out.push({ kind: "code", value: part.slice(1, -1) });
      else if (part.length > 2 && part.startsWith("$") && part.endsWith("$")) out.push({ kind: "math", value: part.slice(1, -1) });
      else if (part.length > 4 && part.startsWith("**") && part.endsWith("**")) out.push({ kind: "bold", value: part.slice(2, -2) });
      else if (part.length > 2 && part.startsWith("*") && part.endsWith("*") && !part.startsWith("**")) out.push({ kind: "italic", value: part.slice(1, -1) });
      else links(part, out);
    }
  });
  return out;
}
