#!/usr/bin/env node
// Renders the LaTeX maths of a self-contained HTML page (the detailed explanation «الشرح المفصّل»)
// with KaTeX, ahead of time, so the page needs no script or CDN to show it:
//
//   node tools/render-math.mjs <source.html> <output.html>
//   node tools/render-math.mjs --source <rendered.html> <source.html>    (back to $...$ for editing)
//
// In the source, write $...$ for maths inside a sentence and $$...$$ for a formula on its own line
// (\$ is a plain dollar sign). Maths is only looked for in text: never inside tags, <script>,
// <style>, <textarea>, <pre>, <code> or comments. Each formula is kept left-to-right (dir="ltr")
// inside Arabic text, and KaTeX's stylesheet with the fonts the page uses is added to <head>.
// On a right-to-left page (<html dir="rtl">), a formula followed by its unit ($100$ kPa), a signed
// number (−20) and a number with its unit (50 mm) are also kept together left-to-right, so Arabic
// text never shows "kPa 100", "20−" or "C°".
// Every formula keeps its LaTeX in a comment, so a published page (tools/hub pack get) can be
// turned back into its source, edited and rendered again.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const katex = require("katex");
const katexDir = path.dirname(require.resolve("katex/dist/katex.min.css"));

/** Parts of the page where `$` is not maths. */
const SKIP = /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<textarea\b[\s\S]*?<\/textarea>|<pre\b[\s\S]*?<\/pre>|<code\b[\s\S]*?<\/code>|<!--[\s\S]*?-->|<[^>]*>)/i;
const ENTITIES = { "&lt;": "<", "&gt;": ">", "&amp;": "&", "&nbsp;": " ", "&quot;": '"', "&#39;": "'" };
const decode = (tex) => tex.replace(/&(lt|gt|amp|nbsp|quot|#39);/g, (entity) => ENTITIES[entity]);

/** The KaTeX font files a class in the rendered maths needs (Main, Math and Size are always kept). */
const FONT_USES = {
  KaTeX_AMS: /\bamsrm\b|\bmathbb\b/,
  KaTeX_Caligraphic: /\bmathcal\b/,
  KaTeX_Fraktur: /\bmathfrak\b/,
  KaTeX_SansSerif: /\bmathsf\b|\bmathsfit\b|\btextsf\b/,
  KaTeX_Script: /\bmathscr\b/,
  KaTeX_Typewriter: /\bmathtt\b|\btexttt\b/,
};

/** KaTeX's stylesheet with only the .woff2 fonts the rendered maths uses, inlined as data URIs. */
function inlineStylesheet(rendered) {
  const css = fs.readFileSync(path.join(katexDir, "katex.min.css"), "utf8");
  return css.replace(/@font-face\{[^}]*\}/g, (face) => {
    const family = /font-family:(KaTeX_[A-Za-z]+)/.exec(face)?.[1] ?? "";
    if (FONT_USES[family] && !FONT_USES[family].test(rendered)) return "";
    const file = /url\(fonts\/([^)]+\.woff2)\)/.exec(face)?.[1];
    if (!file) return "";
    const data = fs.readFileSync(path.join(katexDir, "fonts", file)).toString("base64");
    return face.replace(/src:[^;}]*/, `src:url(data:font/woff2;base64,${data}) format("woff2")`);
  });
}

const STYLE_ID = "katex-inline";
const RENDERED = /<!--tex(\$\$)?:([^>]*?)-->[\s\S]*?<!--\/tex-->/g;
const STYLE = new RegExp(`<style id="${STYLE_ID}">[\\s\\S]*?</style>\n?`);

/**
 * The source of a rendered page: every formula back to $...$ / $$...$$, without KaTeX's stylesheet
 * or the left-to-right spans around numbers and units.
 */
export function unrenderMath(html) {
  return html
    .replace(STYLE, "")
    .replace(RENDERED, (_, block, tex) => {
      const text = decodeURIComponent(tex).replace(/</g, "&lt;");
      return block ? `$$${text}$$` : `$${text}$`;
    })
    .replace(/<span class="nu(?: nw)?" dir="ltr">([^<]*?)<\/span>/g, "$1"); // added again when rendered
}

const PAGE_CSS =
  ".math,.nu{unicode-bidi:isolate}.nw{white-space:nowrap}.math-display{display:block;overflow-x:auto;overflow-y:hidden;padding:.35em 0;max-width:100%;text-align:center}" +
  ".math-display>.katex-display{margin:0}";

const UNITS = ["kg/m³", "Pa/m²", "N·m/rad", "N·m·s/rad", "N·s/m", "N/m", "kg·m²", "rad/s²", "rad/s", "m/s²", "μV/°C",
  "m/Pa", "mWb", "MPa", "GPa", "kPa", "kHz", "MHz", "GHz", "mm⁻¹", "mm", "cm", "km", "μm", "nm", "mH", "μH", "pF", "nF", "μF",
  "kΩ", "MΩ", "mV", "μV", "kV", "mA", "μA", "kW", "mW", "Hz", "Pa", "°C", "rpm", "rad", "ms", "μs", "ns", "dB", "Ω", "V",
  "A", "W", "N", "J", "g", "kg", "m", "H", "F", "s", "%", "m³", "m²", "mm²", "h", "min"];
const UNIT = [...UNITS].sort((a, b) => b.length - a.length).map((u) => u.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("|");
/** Parts of an RTL page left alone when keeping numbers and units together; inline maths is captured. */
const KEEP_LTR = /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<svg\b[\s\S]*?<\/svg>|<title\b[\s\S]*?<\/title>|<select\b[\s\S]*?<\/select>|<textarea\b[\s\S]*?<\/textarea>|<output\b[\s\S]*?<\/output>|<pre\b[\s\S]*?<\/pre>|<code\b[\s\S]*?<\/code>|<!--[\s\S]*?-->|<span class="nu[^"]*" dir="ltr">[\s\S]*?<\/span>|<[^>]*>|\\\$|\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/;
/** A unit, or units divided by units: mV, mV/°C, m³/h. */
const UNIT_EXPR = `(?:${UNIT})(?:/(?:${UNIT}))*`;
const AFTER_MATH = new RegExp(`^(?: |\u00a0)?${UNIT_EXPR}(?![A-Za-z0-9])`);
/**
 * A number (or a range such as 0–10) with an optional sign and unit, or a unit standing alone that
 * would turn round in Arabic text (°C, mV/°C). Numbers without a sign or a unit are not wrapped.
 */
const NUMBER = new RegExp(
  `(?<![\\p{L}\\p{N}_.#&−+±/])(?:([−+±] ?)?\\d+(?:\\.\\d+)?(?:–\\d+(?:\\.\\d+)?)?((?: |\u00a0)?${UNIT_EXPR})?|°C|(?:${UNIT})(?:/(?:${UNIT}))+)(?![A-Za-z0-9])`,
  "gu",
);
const keepLtr = (text) => `<span class="${text.length <= 32 ? "nu nw" : "nu"}" dir="ltr">${text}</span>`;

/**
 * On a right-to-left page, wraps a formula with the unit after it, a signed number, a number or a
 * range with its unit (0–10 V, 0.04 mV/°C) and a unit such as °C on its own in a left-to-right span, writes $20^\circ$C as $20^\circ\text{C}$ and $5\ \mu$V as
 * $5\ \mu\text{V}$. Text already wrapped is left alone, so doing it twice changes nothing.
 */
export function isolateNumbers(html) {
  const parts = html.split(KEEP_LTR);
  for (let i = 1; i < parts.length; i += 2) {
    const math = parts[i];
    if (!/^\$[^$]/.test(math) || i + 1 >= parts.length) continue;
    let tex = math;
    let after = parts[i + 1];
    if (tex.endsWith("\\circ$") && after.startsWith("C")) [tex, after] = [`${tex.slice(0, -1)}\\text{C}$`, after.slice(1)];
    const micro = /^(V|m|s|F|H|A|W|Wb)(?![A-Za-z])/.exec(after);
    if (tex.endsWith("\\mu$") && micro) [tex, after] = [`${tex.slice(0, -1)}\\text{${micro[1]}}$`, after.slice(micro[1].length)];
    const unit = AFTER_MATH.exec(after);
    if (unit) [tex, after] = [keepLtr(tex + unit[0]), after.slice(unit[0].length)];
    parts[i] = tex;
    parts[i + 1] = after;
  }
  return parts
    .map((part, i) =>
      i % 2 === 1 ? part : part.replace(NUMBER, (match, sign, unit) => (sign || unit || !/^\d/.test(match) ? keepLtr(match) : match)),
    )
    .join("");
}

/**
 * Renders every $...$ and $$...$$ of `html`. Returns the new page and how many formulas it has, or
 * throws an error naming the line of the first formula KaTeX cannot read.
 */
export function renderMath(source) {
  const plain = unrenderMath(source); // rendering a rendered page again is safe
  const html = /<html\b[^>]*\bdir\s*=\s*["']?rtl/i.test(plain) ? isolateNumbers(plain) : plain;
  let inline = 0;
  let display = 0;
  const lineOf = (offset) => html.slice(0, offset).split("\n").length;
  let offset = 0;
  const pieces = html.split(SKIP).map((piece, index) => {
    const start = offset;
    offset += piece.length;
    if (index % 2 === 1) return piece; // a tag or a skipped block
    return piece.replace(/\\\$|\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g, (match, block, span, at) => {
      if (match === "\\$") return "&#36;"; // a plain dollar sign, never read as maths again
      const tex = decode(block ?? span).trim();
      const where = `line ${lineOf(start + at)}`;
      if (/[؀-ۿ]/.test(tex)) throw new Error(`${where}: Arabic text inside a formula ($${tex}$): keep words outside the maths`);
      let out;
      try {
        out = katex.renderToString(tex, { displayMode: Boolean(block), output: "html", throwOnError: true, strict: "ignore" });
      } catch (error) {
        throw new Error(`${where}: KaTeX cannot read $${tex}$: ${error.message}`);
      }
      const keep = encodeURIComponent(tex);
      if (block) {
        display++;
        return `<!--tex$$:${keep}--><span class="math math-display" dir="ltr">${out}</span><!--/tex-->`;
      }
      inline++;
      return `<!--tex:${keep}--><span class="math" dir="ltr">${out}</span><!--/tex-->`;
    });
  });
  let page = pieces.join("");
  if (inline + display > 0) {
    if (!/<\/head>/i.test(page)) throw new Error("the page has no </head>: the maths stylesheet goes there");
    page = page.replace(/<\/head>/i, `<style id="${STYLE_ID}">${inlineStylesheet(page)}${PAGE_CSS}</style>\n</head>`);
  }
  return { html: page, inline, display };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const back = args[0] === "--source";
  const [source, output] = back ? args.slice(1) : args;
  if (!source || !output) {
    console.error("usage: node tools/render-math.mjs <source.html> <output.html>\n       node tools/render-math.mjs --source <rendered.html> <source.html>");
    process.exit(1);
  }
  if (back) {
    fs.writeFileSync(output, unrenderMath(fs.readFileSync(source, "utf8")));
    console.log(`${output}: the page's source, with its maths as $...$`);
    process.exit(0);
  }
  try {
    const result = renderMath(fs.readFileSync(source, "utf8"));
    fs.writeFileSync(output, result.html);
    const kb = Math.round(Buffer.byteLength(result.html) / 1024);
    console.log(`${output}: ${result.inline} inline and ${result.display} display formulas, ${kb} KB`);
  } catch (error) {
    console.error(`${source}: ${error.message}`);
    process.exit(1);
  }
}
