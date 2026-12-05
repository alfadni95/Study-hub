# Homework on the lecture page — short design (approved 5 Dec 2026: "الخيار 1، ابدأ")

## Intent
A student who opens a lecture sees that lecture's homework at the bottom, with the problems
themselves (not only a download button), and, in small text underneath, the due date and the time
left. Today the homework appears only on the Assignments page, as a download chip.

## Approaches (admin picked 1)
1. **The problem pages themselves, in the existing slide viewer** (picked). The homework PDF holds
   the problem pages cut from the lecture PDF or the course reference (as the three IMS homeworks
   already do: e.g. Bentley problems 2.1–2.17, 3 pages). Tables, equations and figures stay exactly as
   in the book; zoom and "save on this device" come for free; no transcription errors.
2. Problems typed out as text with `$maths$` — rejected: tables and figures must be rewritten by hand,
   more errors, more work per homework.
3. Both — rejected: twice the work for little gain.

## Design
- **Where:** a section `#homework` ("الواجب") after the lecture material and links, just above the
  discussion (the discussion can be long; homework below it would be hard to find). A "الواجب"
  shortcut chip joins the shortcuts at the top of the lecture page.
- **What:** every assignment linked to this lecture (`Assignment.lectureId`) that the user may see:
  published ones for students; staff also see drafts, marked "مسودة". For each:
  title; description (MathText) if any; each **PDF** attachment in a `DocumentCard` (first one open);
  other attachments and the "submit here" link as chips; then a **small line at the bottom**:
  time left (coloured as on the Assignments page: soon = warn, overdue = danger, done = "تم") · the full
  due date and time (`formatDateTime`), and the "done" tick (same action as the Assignments page).
- **Viewer for homework pages:** no page memory and no "add note at this page" (both are tied to
  lecture resources); "save on this device" works, filed under the lecture.
- **Getting the contents:** done by Claude Code with the `add-assignment` skill, which now says:
  always link the lecture (`--lecture`), and when the problems are in the lecture PDF or the course
  reference, cut exactly those pages into a small PDF (`qpdf`) and attach it; the description is a
  one-line pointer (problem numbers, pages). The existing IMS homeworks already fit.

## Non-goals
Typing problems as text; changing the Assignments page; page memory for homework pages.

## Checks
Unit: assignments of one lecture, drafts hidden from students, shown to staff, attachment mime/size.
E2E `tests/e2e/homework.mjs`: homework section and shortcut, viewer shows the pages, due line with
time left and date, done tick, draft hidden from the student. Plus npm test, tsc, eslint, phase1, phase2.
