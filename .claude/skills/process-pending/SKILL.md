---
name: process-pending
description: Generate and publish the study pack (objectives, summary, board, quiz, flashcards, plus a general summary, the overview in the other language, an infographic image, a mind map, a detailed step-by-step explanation and a slide-by-slide translation and explanation) for every Study Hub lecture marked pending. Use when asked to process pending lectures or to generate study packs.
---

# Process pending lectures

Each lecture marked **pending** gets a study pack made from its slides and published through `tools/hub`.

`tools/hub` needs `HUB_URL` and `HUB_API_TOKEN` in the environment. If a command says one is missing,
stop and ask the user to set them (README → "Managing the site from Claude Code"). Run commands from
the repository root.

## Steps

1. List the work:

   ```bash
   tools/hub pending
   ```

   Each line ends with the lecture id. A lecture whose document is not `ready` yet is still being
   converted: `tools/hub wait <lectureId>` waits for it. A lecture with `no document` cannot be
   processed — report it and move on.

2. For each lecture, work in its own scratch folder (not inside the repository), for example
   `<scratchpad>/pack-<lectureId>/`:

   ```bash
   tools/hub pdf <lectureId> -o <folder>/slides.pdf
   ```

   It prints `saved <file> (resource <id>)`: keep that id, it is the `resourceId` of
   `slide-notes.json`.

   Then check what the lecture already has: `tools/hub pack get <lectureId>`. A board, mind map,
   infographic, quiz or flashcards that already exist were usually added by staff in the site:
   **keep them**. Generate
   only the missing parts and publish each with `tools/hub pack part` instead of `pack put`.

3. **Read the whole PDF** (Claude Code: the Read tool; Gemini CLI: `read_file`). For more than 10
   pages read in ranges (`pages: "1-10"`, `"11-20"`, …) and keep a note of which page each fact is
   on. Do not skip pages.

4. Write the files into the folder, following **Generation rules** below exactly:
   `objectives.json`, `summary.txt`, `board.html`, `quiz.json`, `flashcards.json`, `mindmap.html`,
   `explainer.html` («الشرح المفصّل»: written as `explainer.src.html` outside the folder, then
   rendered with `node tools/render-math.mjs <scratch>/explainer.src.html <folder>/explainer.html`),
   `general-summary.md`, `translation.json`, `slide-notes.json`, and the infographic: write `infographic.html` (keep it outside the pack folder or delete it
   after) and render it to an image in the folder:

   ```bash
   node tools/render-infographic.mjs <scratch>/infographic.html <folder>/infographic.png
   ```

   It prints the size (1080 px wide). Look at the PNG with the Read tool before publishing.
   `pack put` sends the parts, then uploads `infographic.png`. The mind map, detailed explanation,
   infographic, general summary, translation and slide notes are extras: the lecture is READY
   without them, but generate all six for every lecture.

5. Check, then publish:

   ```bash
   tools/hub pack put <lectureId> <folder> --dry-run
   ```

   ```bash
   tools/hub pack put <lectureId> <folder>
   ```

   If the pack is rejected, the command lists every problem (for example
   `summary: must be at most 80 words (it has 93)`). Fix exactly those and run it again. Never
   work around a rejection by deleting a part.

6. Confirm with `tools/hub lecture show <lectureId>` that it says `pack: READY`.

7. **Homework, exercises and lab tasks.** Anything the slides ask students to do — homework
   («واجب», "Homework"/"Assignment"), exercises («تمرين», «مسائل وتدريبات», "Exercise") and lab
   tasks ("Lab", "Lab tasks") — goes into the course's assignments, one assignment per lecture
   and kind (e.g. "تمارين المحاضرة 2: …", "Lab 2: …"). First `tools/hub assignments <course>` so
   nothing is added twice, then `tools/hub assignment create <course> "<title>" "<due>" --lecture
   <lectureId> --desc "<the tasks as written, with their slide pages>"`. Descriptions are plain
   text: keep line breaks, number the tasks, write maths as `$...$`; no Markdown. Worked examples
   that come with their solution are not tasks. Due date: the slides rarely give one; the user
   wants it before the next lecture, 23:59 Riyadh time (ask if the next lecture's date is not
   clear). Still keep exercise solutions hidden on the board and never solve the homework there.

8. When all lectures are done, report per lecture: course, lecture number and title, how many
   questions and cards were published, any homework added (with its due date), and anything you
   were unsure about or left out because the slides did not cover it.

## Generation rules

**Source.** Use only what is in the lecture's own PDF. Do not add outside facts, examples, formulas
or history, even when you know them. If the slides are thin, produce fewer items rather than
inventing content (the site accepts as few as 3 questions and 5 cards). You cannot hear audio or
watch video: the PDF is the only source. The one exception is the board's **real-world** section
(see board.html below): it is clearly labelled as going beyond the slides, and nothing from it goes
into the quiz or the flashcards.

**Language.** Write in the lecture's language (Arabic slides → Arabic pack; mixed → follow the body
text). Keep technical terms exactly as the slides write them, including English terms inside Arabic text.

**Maths.** Write formulas as LaTeX between dollar signs, `$f_s \ge 2 f_{max}$`. Inside JSON every
backslash is doubled: `"$f_s \\ge 2 f_{max}$"`.

**Source pages.** Every question and every card carries the PDF page it came from
(`"source": { "page": 14 }`, counting from 1). Use the page where the fact is actually stated.

### objectives.json — 3 to 6 short bullets

```json
["Explain why a signal must be sampled at twice its highest frequency", "Compute the alias frequency of an undersampled tone"]
```

Each starts with a verb a student can be tested on (Derive, Explain, Compute, Compare, Identify…).
Not "Understand" or "Learn about".

### summary.txt — at most 80 words

Plain text, one short paragraph: what the lecture establishes and why it matters. Count the words;
81 is rejected. No bullet list, no "This lecture covers".

### general-summary.md — «ملخص عام», at most 900 words

A revision sheet of the whole lecture, in the lecture's language, about 1–2 phone screens. Plain
text, never HTML: a line starting `## ` is a topic heading, a line starting `- ` is a bullet, other
lines are paragraphs, maths as `$...$` (single backslashes: this is not JSON).

- One `## ` heading per main topic of the lecture, in the slides' order (at least one).
- Under each: the key definitions, the formulas and the method steps as short bullets.
- End with `## Remember` (Arabic lectures: `## تذكّر`): 3–5 common mistakes or exam points the
  slides make.
- Only what the slides say; it says more than the 80-word summary, not something different.

```text
## The general measurement system
- Elements: sensing → signal conditioning → signal processing → data presentation
- Measurement error $E = O - I$ (measured minus true value)
## Remember
- The error's sign matters: a reading below the true value gives a negative error
```

### translation.json — the overview and general summary in the other language

The site shows a «ع | EN» switch on the overview and the general summary. The slides' language is
in the parts above; this file holds the other one (`"lang": "ar"` for English slides, `"en"` for
Arabic slides):

```json
{ "lang": "ar", "objectives": ["…"], "summary": "…", "generalSummary": "## …\n- …" }
```

- Same number of objectives, same limits: 3–6 objectives, summary at most 80 words, general
  summary at most 900 words with `## ` headings (inside JSON, newlines are `\n` and backslashes are
  doubled).
- A faithful translation, not a rewrite: same facts, same order, formulas unchanged.
- Keep technical terms as the slides write them: in Arabic text write the English term, with the
  common Arabic term in brackets the first time («دالة التحويل (transfer function) $G(s)$»). Arabic
  in فصحى, short sentences.

### slide-notes.json — «ترجمة وشرح», one entry per page

Shown under the slide in the lecture's PDF viewer when a student presses «ترجمة وشرح»; it turns
with the slide. Write it from the PDF you saved in step 2, **every page, in order**: read the
page's text and, when it has formulas, a diagram or a table, look at the page image too.

```json
{ "resourceId": "<id from tools/hub pdf>",
  "slides": [{ "page": 1, "title": "…", "translation": "…", "explanation": "- …\n- …" }] }
```

- One entry per page of that document (1–300), each page once, in page order. A page without an
  entry shows «لا يوجد شرح لهذه الشريحة», so leave none out.
- All text in Arabic فصحى: plain lines, `- ` bullets, `$...$` maths, never HTML (inside JSON,
  newlines are `\n` and backslashes are doubled). Separate «و» from a formula: «و $x$», not «و$x$».
- `title`: the slide's title in Arabic, at most 150 characters.
- `translation`: a faithful Arabic translation of everything on the slide, at most 300 words. Keep
  technical terms as the slide writes them, with the Arabic term in brackets the first time;
  formulas unchanged. Leave it out when the slide is already in Arabic.
- `explanation`: 5–8 short lines (at most 150 words) explaining the slide in simple words, as a
  teacher would, **only from the lecture**. When the slide has a worked example, walk through it
  step by step; never invent an example the lecture does not give.
- A cover, outline or "end of part" slide gets a one-line explanation and a short translation.

### quiz.json — 10 to 15 questions (fewer if the slides are thin)

```json
[
  {
    "question": "A 7 kHz tone is sampled at 10 kHz. At what frequency does it appear?",
    "options": ["7 kHz", "5 kHz", "3 kHz", "17 kHz"],
    "answer": 2,
    "explanation": "Sampling at 10 kHz folds frequencies above 5 kHz: 10 − 7 = 3 kHz.",
    "difficulty": "medium",
    "source": { "page": 4 }
  }
]
```

- Exactly 4 options, all different; `answer` is the position of the correct one, counting from 0.
- One option is clearly correct **according to the slides**; the other three are plausible mistakes
  a student would really make (wrong unit, off by a factor of two, the neighbouring concept), not jokes.
- Vary the position of the correct answer across the quiz.
- A mix of recall, understanding and short calculation. About 30% `easy`, 50% `medium`, 20% `hard`.
- The explanation teaches: say why the right answer is right and, where it helps, why the tempting
  wrong one is wrong. It must be checkable against the source page.
- No "all of the above" / "none of the above". No question that depends on another question.

### flashcards.json — 20 to 30 cards (fewer if the slides are thin)

```json
[{ "front": "Nyquist rate", "back": "The lowest sampling rate that avoids aliasing: $2 f_{max}$", "source": { "page": 3 } }]
```

One idea per card. The front is a term or a short question; the back is short enough to recall
(a definition, a formula, a condition). Do not reuse the quiz questions word for word.

### board.html — one self-contained page

A single HTML file starting with `<!doctype html>`, with all CSS and JavaScript inline.

The board is the richest part of the pack and the user wants it to be worked hard on, not a
summary with one slider. Sections, in this order, with a short link bar at the top:

1. **Key ideas** — the lecture's definitions, theorems and formulas.
2. **Worked examples** — the slides' own examples, step by step.
3. **Lab** — two or three substantial interactive tools built on the lecture's methods, for
   example: a step-by-step solver that takes the student's own numbers and shows every step of the
   lecture's method with exact fractions, then checks the result a second way (direct
   substitution, long division, a numerical integral); an explorer where sliders change a plot and
   show where a condition breaks (convergence, stability); a "build it / match the target"
   challenge. For the slides' exercises, hide the worked solution behind "show the solution" so
   students try first. Never solve the lecture's homework on the board.
4. **Real world** («من الواقع») — two or three applications from daily life or engineering
   (money, sound, motion, circuits, sensors…), each with its own interactive simulation or
   animation (canvas animation, Web Audio sound, live chart). Label the section as enrichment from
   outside the slides. Every number and formula in it must be correct; prefer well-known, simple
   models and tie each one back to the lecture's formula.
5. **Games** — at least two: a quiz race (10 rounds generated at random from the lecture's rules,
   score, streak, explanation after each answer, play again) and a matching game (tap a card,
   then its pair). Build the right answers from the same formulas you teach, and make the wrong
   options the real mistakes students make.
6. **Self-check** — 3–5 questions with show/hide answers.

Before publishing, open the board in a phone-sized headless browser (Playwright is installed):
move every slider to its ends, press every button and preset, play both games to the end, and
check there are no JavaScript errors and no horizontal scrolling, in light and dark mode.
- It runs inside a sandboxed iframe with no access to the site: no `localStorage`,
  `sessionStorage` or cookies (using them gets the pack rejected), no login, no forms that submit.
- No external files: no CDN scripts, web fonts or remote images. Draw with canvas/SVG and write
  maths in plain HTML (`<sub>`, `<sup>`, Unicode symbols).
- Works on a phone: `<meta name="viewport" content="width=device-width, initial-scale=1">`, fluid
  widths, tap targets of at least 44 px, readable in a 360 px wide screen, no horizontal scrolling.
- For Arabic lectures set `<html lang="ar" dir="rtl">`. Give number sequences, formulas, plots,
  range sliders and `<select>` menus `dir="ltr"`, or they show reversed. Text inside `<option>` is
  plain text: use Unicode (`3ᵏ`, `δₖ`), not `<sup>`/`<sub>`.
- Keep it under 1.5 MB (normally far below).
- Dark mode with `prefers-color-scheme`.
- Same source rule as the rest of the pack, except the labelled real-world section.

### mindmap.html — the lecture as an interactive mind map

Same technical rules as the board (one self-contained HTML page, sandboxed, no storage, no
external files, phone first, `dir` rules for Arabic, dark mode, under 1.5 MB).

- A central topic (the lecture title) with **4–7 main branches** that follow the lecture's own
  structure; sub-branches carry short phrases and formulas (2–6 words, or one formula), never
  paragraphs.
- Starts with the main branches open and their sub-branches closed; tap a node to open or close
  it; drag to move the map; pinch or buttons (+ / − / reset) to zoom. Draw links with SVG.
- Each main branch has its own colour; a node can show its slide page (`p. 7`) in small text.
- Only what is in the slides (no real-world section here).

### explainer.html — «الشرح المفصّل», the lecture taught step by step

A long interactive lesson of the whole lecture, slide by slide, next to the general summary. Its
rules, and the content brief the user wrote, are in
[`explainer.md`](explainer.md) in this folder: read it in full before writing one. In short:
one self-contained Arabic HTML page (board's sandbox rules, at most 3 MB), maths written as
`$...$` and rendered with `tools/render-math.mjs`, the lecture's order with slide numbers, every
derivation step, SVG diagrams, simulations, worked examples, student questions and self-checks
that never block the page; anything beyond the slides sits in a labelled box.

### infographic — one portrait image that sums the lecture up

Write `infographic.html` and render it with `tools/render-infographic.mjs` (540 CSS px wide, scale
2, full height → a PNG 1080 px wide). The site shows it full width and students can download it.

- Portrait, 540 px wide layout, about 2–3 phone screens tall; no horizontal overflow (the script
  warns if the page is wider than 540 px).
- Headings readable on a phone without zooming (at least 20 px; body text at least 14 px).
- Content: the lecture title, its key ideas, its main formulas, and one flow (steps of a method)
  or comparison (table or side-by-side) from the slides. Nothing that is not in the slides.
- Clear sections with icons drawn in SVG or Unicode, a strong colour palette with good contrast,
  light background (it is an image, so no dark mode). No external fonts or images: use system
  fonts (`font-family: system-ui, "Segoe UI", Tahoma, sans-serif`).
- Arabic lectures: `<html lang="ar" dir="rtl">`, formulas `dir="ltr"`.
- PNG under 8 MB (normally far below).

## Before publishing, check your own work

- Every answer key against the slide it cites — a wrong key is the worst mistake this skill can make.
- Every `source.page` exists in the PDF and really contains the fact.
- Word count of the summary.
- The board opens without errors (read it through once; make sure every element the script uses exists).
- The mind map opens with its main branches showing, and tapping a branch opens and closes it.
- The general summary and its translation cover the same topics in the same order, and every
  formula is identical in both.
- `slide-notes.json` has an entry for every page of the PDF, and each translation matches its
  own page (spot-check the first, a middle and the last page against the page images).
- The infographic PNG: read it with the Read tool; every heading readable, nothing cut off, no
  text overflowing its box, every formula and number matching the slides.
