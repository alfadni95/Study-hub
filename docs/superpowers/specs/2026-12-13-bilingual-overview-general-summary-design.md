# Bilingual overview and «ملخص عام» (general summary) — design

Approved by the admin on 13 December («ابدأ»), after option (A) and the defaults below were proposed.

## Intent

Students should grasp a lecture quickly in the language that suits them, while still seeing the
English terms they will meet in the exam. Today the overview (3–6 objectives and a summary of at
most 80 words) exists only in the slides' language, which for most courses is English.

1. **«نظرة عامة» / Overview in two languages:** the objectives and the short summary in Arabic and
   English, with a small «ع | EN» switch on the card.
2. **«ملخص عام» / General summary:** a new study-pack section, a revision sheet of the whole lecture
   (about 1–2 phone screens): organised by the lecture's topics, with its definitions, formulas and
   method steps. It is in both languages with the same switch, has a ✦ shortcut next to the board,
   infographic, mind map, quiz and flashcards, and a «أبلغ عن خطأ» button.

## Goals, non-goals, anti-goals

- Goals: both sections readable in Arabic and English; the general summary as its own card and
  shortcut; Claude generates both for new lectures; existing lectures get them after the admin's
  go-ahead (live content change).
- Non-goals: translating the quiz, flashcards, board, mind map or infographic; a site-wide
  "content language" setting; editing these parts in the site (Claude publishes them; staff can
  still report errors).
- Anti-goals: a lecture that stops being READY or loses its pack because the new parts are
  missing; Arabic text that replaces the slides' English terms (they stay, e.g. «دالة التحويل G(s)»);
  any HTML from the content reaching the page.

## Approaches

- **Chosen — two new pack parts.** `generalSummary` (text, the lecture's language) and
  `translation` (the objectives, summary and general summary in the other language, with its
  language code). Both optional, like the mind map. Fits how packs are stored, checked and
  published today (`src/lib/pack.ts`, `tools/hub pack part`).
- Separate columns per language for every part (`objectivesAr`, `summaryEn`…): needs knowing each
  lecture's language and doubles every rule; rejected.
- Translating in the browser on the fly: needs an outside service and gets technical terms wrong;
  rejected.
- (B) for the general summary — only moving the 80-word paragraph to its own card — was offered
  and not chosen: a separate section only adds something if it says more.

## Design

**Pack parts** (`src/lib/pack.ts`, optional, not in `REQUIRED_PARTS`):

- `generalSummary`: plain text, at most 900 words. A tiny format, rendered by the site (never as
  HTML): a line starting `## ` is a topic heading, a line starting `- ` is a bullet, other lines are
  paragraphs, `$...$` is maths (as everywhere in the pack). At least one `## ` heading.
- `translation`: `{ "lang": "ar" | "en", "objectives": [...], "summary": "...", "generalSummary": "..." }`.
  `objectives` and `summary` follow the same limits as the main ones; `generalSummary` the same as
  above and is optional (a lecture may have a translated overview before its general summary).
  `lang` is the language of the translation, i.e. not the slides' language.

Storage: `StudyPack.generalSummary` (text) and `StudyPack.translation` (JSON text). Removing a part
keeps READY, as with the mind map. Reports gain `GENERAL_SUMMARY`. Search indexes the general summary
and the translation along with the title, objectives and summary, so an Arabic search finds an
English lecture.

**Lecture page.**

- The overview card gets a «ع | EN» switch when the pack has a translation. It opens in the
  site's language when that version exists, otherwise in the slides' language; the student's
  choice is remembered on the device (localStorage, per device, not per lecture), and the same
  switch value applies to the general summary card. Without a translation the card is unchanged
  and shows no switch.
- Order of cards and ✦ shortcuts: overview, **general summary**, board, infographic, mind map,
  quiz, flashcards. Names: «ملخص عام» / "General summary".
- Each version is shown with its own direction (`dir="rtl"` for Arabic, `ltr` for English).

**Claude's side.** `tools/hub`: pack folder files `general-summary.md` and `translation.json`;
`hub pack part <id> generalSummary|translation <file>`; `pack get -o` saves both. The skills
`process-pending`, `regenerate` and `fix-reports` and the MCP rules describe both parts and their
content rules:

- General summary: only what is in the slides; one `##` per main topic of the lecture in its order;
  under each, the key definitions, the formulas (as `$...$`) and the method steps as short bullets;
  ends with a «تذكّر / Remember» heading of 3–5 common mistakes or exam points from the slides.
- Translation: a faithful translation, not a rewrite; technical terms stay as the slides write them
  (English inside Arabic text, with the Arabic term in brackets the first time when it is common);
  formulas unchanged.

## Rollout

After the admin approves the merge, generate the general summary and the translation for the
published lectures, one course first for the admin to review (it changes live content).

## Left to the builder

Exact switch markup; the e2e flow; small copy beyond the names above.
