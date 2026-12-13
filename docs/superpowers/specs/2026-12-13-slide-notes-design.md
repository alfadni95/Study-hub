# Slide translation and explanation («ترجمة وشرح») — design

Approved by the admin on 2026-12-13 ("ابدأ"), after changing the first idea (explain the current
slide from the video) to: a translation of the slide with a simple explanation, in the PDF viewer.

## Intent

A student reading the English slides in the lecture's PDF viewer presses «ترجمة وشرح» and, right
under the slide they are on, reads that slide translated into Arabic and explained simply. Turning
the slide turns the explanation with it. The point is to understand the slide in front of you
without leaving it or searching another document.

## Goals

- One entry per slide of the lecture's main slides document: page number, title, Arabic
  translation of the slide's text, and a simple Arabic explanation (5–8 short lines).
- A «ترجمة وشرح» button in the PDF viewer's controls (next to «أضف ملاحظة») that opens a panel
  directly under the slide, showing the entry for the page on screen.
- «السابقة / التالية» buttons inside the panel that turn the slide itself (viewer and panel stay
  on the same page). Swiping or the viewer's own arrows move the panel too.
- Written as part of the study pack when a lecture is processed (new lectures), and added to the
  24 existing lectures, course by course (CST1 first, screenshots to the admin before the rest).

## Non-goals

- Nothing to do with the video (no timing, no transcription).
- No generation inside the site: entries are written ahead of time and stored like the other
  pack parts, so they can be reviewed, reported and searched.
- Other documents of the lecture (e.g. a separate notes PDF), course files and homework
  attachments get no button.

## Anti-goals

- Content invented beyond the lecture: the translation is faithful; the explanation uses only
  what the slides (and their worked examples) say. No made-up examples.
- A panel that hides the slide: it sits under the slide, never over it, on phones too.

## Approaches

1. **Pre-written entries stored in the pack (chosen).** Same path as «الملخص العام»: written by
   Claude while processing the lecture, validated, stored, searchable, reportable.
2. **Generated on demand when a student presses the button.** Needs an AI service running inside
   the site, a running cost, and nobody reviews the result. The site does not work this way.
3. **Per-slide timing from the video** (the first idea). Dropped by the admin: the PDF viewer
   already knows exactly which slide is open.

## Decisions

- **Data (new optional pack part `slideNotes`, file `slide-notes.json`):**
  `{ "resourceId": "<the slides document's id>", "slides": [ { "page": 1, "title": "...",
  "translation": "...", "explanation": "..." } ] }`.
  - `resourceId` names the document the pages belong to (the one `hub pdf` prints), so adding or
    reordering documents later cannot attach the notes to the wrong file. The service checks it
    is a DOCUMENT of the same lecture.
  - `page`: whole number ≥ 1, each page at most once; entries are stored in page order.
  - `title`: 1–150 characters. `explanation`: required, at most 150 words.
  - `translation`: optional (left out when the slides are already Arabic, e.g. some AEM
    lectures), at most 300 words.
  - Text format as in the general summary: plain lines, `- ` bullets, `$...$` maths, never HTML.
  - 1–300 entries. A page with no entry (e.g. "End of part 1") shows "no explanation for this
    slide" in the panel.
- **Panel:** under the viewer's controls; header «الشريحة 7 من 24 · title» with the AI label;
  «الترجمة» then «الشرح المبسط»; a report button (report part `SLIDE_NOTE`, item = page); then
  «‹ السابقة · التالية ›». Content is Arabic (`lang="ar" dir="rtl"`) whatever the site language;
  the labels follow the site language. Open/closed is remembered on the device.
- **Search:** titles, translations and explanations are added to the lecture's search text.
- **Tools:** `hub pack part <id> slideNotes slide-notes.json`, `hub pack get` writes the file;
  MCP rules and the process-pending / add-lecture / regenerate / fix-reports skills describe it.

## Left to the builder

Component structure, exact class names, how the open state is stored.
