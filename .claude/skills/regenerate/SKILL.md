---
name: regenerate
description: Redo one part of one Study Hub lecture's study pack (objectives, summary, board, quiz, flashcards, mind map, detailed explanation, infographic, general summary, translation or slide notes), for example "harder quiz" or "shorter summary". Use when the user asks to change or improve part of an existing pack.
---

# Regenerate one part

Input: which lecture, which part (`objectives`, `summary`, `board`, `quiz`, `flashcards`, `mindmap`,
`explainer`, `infographic`, `generalSummary`, `translation` or `slideNotes`), and what
should change ("harder quiz", "shorter summary", "add a slider to the board"…).

`tools/hub` needs `HUB_URL` and `HUB_API_TOKEN`. Run commands from the repository root.

1. Find the lecture id: `tools/hub lectures <CODE>` lists a course's lectures with their ids.

2. In a scratch folder (not inside the repository), fetch what exists and the slides:

   ```bash
   tools/hub pack get <lectureId> -o <folder>
   ```

   ```bash
   tools/hub pdf <lectureId> -o <folder>/slides.pdf
   ```

3. Read the PDF again (in page ranges if it is long) and the current part. Rewrite **only the
   requested part**, applying the user's request, and keep following every generation rule in
   `.claude/skills/process-pending/SKILL.md` (slides only, lecture's language, source pages, limits).
   - "Harder quiz": more calculation and multi-step understanding, closer distractors; shift the
     mix toward `medium`/`hard`. Still answerable from the slides alone.
   - "Shorter summary": tighter wording, still at most 80 words.
   - Keep questions and cards that were fine word for word — their text is their identity, so
     students keep their flashcard progress on unchanged cards.

4. Check, then publish just that part:

   ```bash
   tools/hub pack part <lectureId> <part> <folder>/<file> --dry-run
   ```

   ```bash
   tools/hub pack part <lectureId> <part> <folder>/<file>
   ```

   Files: `objectives.json`, `summary.txt`, `board.html`, `quiz.json`, `flashcards.json`,
   `mindmap.html`, `explainer.html`, `general-summary.md`, `translation.json`, `slide-notes.json` (the whole file,
   every page, even to change one slide), and for the infographic the rendered
   image (rules for each in the `process-pending` skill). When you change the objectives, summary
   or general summary, update `translation.json` to match and send it too, so both languages
   say the same thing.

   ```bash
   node tools/render-infographic.mjs <scratch>/infographic.html <folder>/infographic.png
   ```

   ```bash
   tools/hub pack part <lectureId> infographic <folder>/infographic.png
   ```

   The detailed explanation is published with its maths rendered: turn it back into its source
   with `node tools/render-math.mjs --source <folder>/explainer.html <scratch>/explainer.src.html`,
   edit that, render it again into `<folder>/explainer.html` and check it in a browser (rules in
   `.claude/skills/process-pending/explainer.md`).

   (`pack get -o` saves `mindmap.html` but not the infographic's source: rewrite its HTML from the
   slides following the rules in the `process-pending` skill, and look at the PNG before sending.)
   Fix any listed problems and repeat. The other parts are left untouched.

5. Report what changed in a few lines (for a quiz: how many questions changed and the new
   difficulty mix).
