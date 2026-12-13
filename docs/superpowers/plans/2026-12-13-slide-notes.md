# Slide translation and explanation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A «ترجمة وشرح» button in the lecture's PDF viewer that opens, under the slide, that slide's Arabic translation and simple explanation, turning with the slide.

**Architecture:** One optional pack part `slideNotes` (`{ resourceId, slides: [{ page, title, translation?, explanation }] }`) validated in `src/lib/pack.ts`, checked against the lecture's documents and stored as JSON on `StudyPack`, published by `tools/hub` and MCP. The lecture page passes the entries to the matching document's `PdfViewer`, which shows a toggle and a `SlideNotesPanel` for the page on screen.

**Tech Stack:** Next.js 16, Prisma 7 + SQLite, next-intl, react-pdf, vitest, Playwright e2e scripts.

**Spec:** `docs/superpowers/specs/2026-12-13-slide-notes-design.md`

## Global Constraints

- Part name `slideNotes`, hub file `slide-notes.json`; not in `REQUIRED_PARTS` (never changes READY).
- Shape: `{ "resourceId": string, "slides": [{ "page": int ≥ 1, "title": 1–150 chars, "translation"?: ≤ 300 words, "explanation": required, ≤ 150 words }] }`; 1–300 entries; each page at most once; stored in page order.
- `resourceId` must be a DOCUMENT resource of the same lecture, checked also on dry-run.
- Text: plain lines, `- ` bullets, `$...$` maths, rendered with `SummarySheet` (never HTML).
- Names: button `pack.slideNotes` = «ترجمة وشرح» / "Translate & explain"; panel labels `pack.slideNoteHeading` = «الشريحة {page} من {pages}» / "Slide {page} of {pages}", `pack.slideTranslation` = «الترجمة» / "Translation", `pack.slideExplanation` = «الشرح المبسط» / "Simple explanation", `pack.slideNoteMissing` = «لا يوجد شرح لهذه الشريحة» / "No explanation for this slide", `pack.prevSlide` = «السابقة» / "Previous", `pack.nextSlide` = «التالية» / "Next"; report part `SLIDE_NOTE` (item = page as text), `admin.parts.SLIDE_NOTE` = «ترجمة وشرح الشريحة» / "Slide explanation".
- Panel content `lang="ar" dir="rtl"`; open state in `localStorage` key `slideNotesOpen` ("1"/"0"), wrapped in try/catch.
- Only the lecture page passes notes, only to the document whose id equals `slideNotes.resourceId`.
- Every text in both `ar.json` and `en.json`; logical CSS classes.
- Verify: `npm test`, `npx tsc --noEmit`, `npx eslint src tests`; after `next build`, on fresh DBs: `phase1`, `phase3`, `summary`, `slidenotes`.

## Review Focus

- A `slideNotes` whose `resourceId` is another lecture's document (or a VIDEO) is refused with `slideNotes.resourceId: must be a document of this lecture`, also with `--dry-run`, and nothing is stored.
- A slide text containing `<img src=x onerror=alert(1)>` shows as text; no `img` element inside the panel.
- Pages with no entry (and pages beyond the last entry) show «لا يوجد شرح لهذه الشريحة» instead of a stale or wrong slide's text.
- Turning the slide with the viewer's arrows, the page box or a swipe moves the panel; the panel's buttons move the viewer; both disabled at the ends.
- With `localStorage` throwing, the button still opens and closes the panel.

---

### Task 1: Rules, storage, service

**Files:**
- Modify: `src/lib/pack.ts`, `prisma/schema.prisma` (+ migration `slide_notes`), `src/lib/services/packs.ts`, `src/lib/search.ts`
- Test: `tests/pack-slide-notes.test.ts` (new), `tests/pack.test.ts` (allowed-list message)

**Interfaces:**
- Produces: `type SlideNote = { page: number; title: string; translation?: string; explanation: string }`, `type SlideNotes = { resourceId: string; slides: SlideNote[] }`; `Pack.slideNotes?: SlideNotes`; `PACK_PARTS` += `"slideNotes"`; `LIMITS.slideNotes = [1, 300]`, `LIMITS.slideTitleChars = 150`, `LIMITS.slideTranslationWords = 300`, `LIMITS.slideExplanationWords = 150`.
- Produces: `PackView.slideNotes: SlideNotes | null`; `getPackRaw` returns it; `REPORT_PARTS` += `"SLIDE_NOTE"`. Column `StudyPack.slideNotes String?` (JSON).

- [ ] **Step 1: Failing tests** in `tests/pack-slide-notes.test.ts`:
  - valid two-slide part (pages given 2 then 1) → ok, stored order `[1, 2]`; entry without `translation` → ok.
  - errors (exact prefixes): `slideNotes: must be an object with resourceId and slides`; `slideNotes.slides: must have 1 to 300 items (it has 0)`; `slideNotes.slides[0].page: must be a whole number of at least 1`; duplicate page 3 → `slideNotes.slides[1].page: page 3 appears twice`; empty title → `slideNotes.slides[0].title: must not be empty`; 151-char title → `…title: must be at most 150 characters`; 151-word explanation → `slideNotes.slides[0].explanation: must be at most 150 words (it has 151)`; 301-word translation → `…translation: must be at most 300 words (it has 301)`.
  - `putPack` partial with `slideNotes` for the lecture's DOCUMENT → stored, READY unchanged; with another lecture's document id, a VIDEO id, or an unknown id → `PackInvalidError` listing `slideNotes.resourceId: must be a document of this lecture`, nothing stored, also with `dryRun`.
  - `getPack` / `getPackRaw` return the part; a student `SLIDE_NOTE` report with `itemId: "2"` stores excerpt `"<title of page 2> — <explanation…>"` (≤ 500 chars).
  - search finds the lecture by a word only present in a slide explanation («الموصلية»).
- [ ] **Step 2: Run** `npx vitest run tests/pack-slide-notes.test.ts` — Expected: FAIL (unknown part).
- [ ] **Step 3: Implement.** `checkSlideNotes(value, errors)` in `pack.ts` (reuse the word counter); schema column + `npx prisma migrate dev --name slide_notes` + `npx prisma generate`; in `putPack` after validation, look up the resource (`id`, `lectureId`, `kind: "DOCUMENT"`) and treat a miss like a validation error (same FAILED/dry-run handling); store JSON, `hasAnyPart`, view/raw, excerpt, re-index when it changes; `indexLecture` adds titles, translations and explanations.
- [ ] **Step 4: Run** `npx vitest run tests/pack-slide-notes.test.ts tests/pack.test.ts tests/pack-summary.test.ts tests/pack-services.test.ts tests/search.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** "Slide notes: rules, storage and service".

### Task 2: tools/hub and MCP

**Files:** `tools/hub`, `src/lib/mcp.ts`, `src/lib/mcpRules.ts`; Test: `tests/admin-api.test.ts`, `tests/mcp.test.ts`

**Interfaces:** Consumes Task 1's part. Produces hub `pack part <id> slideNotes <file>` and `slide-notes.json` in `pack put`/`pack get`.

- [ ] **Step 1: Failing tests:** admin API `PATCH lectures/:id/pack` with `{ slideNotes }` → 200 and `GET` returns it; a bad `resourceId` → 400 with the message; `get_rules` text contains `slideNotes`.
- [ ] **Step 2: Run** them — Expected: FAIL on the rules text.
- [ ] **Step 3: Implement:** hub `PARTS`, `PART_FILES.slideNotes = ["slide-notes.json"]`, help text; MCP part lists; `mcpRules` content rule: one entry per slide of the main document (`resourceId` = the id `hub pdf` prints); title in Arabic; `translation` = faithful Arabic translation of the slide's text (terms in English with the Arabic term in brackets the first time, formulas unchanged), left out when the slide is already Arabic; `explanation` = 5–8 short Arabic lines in simple words, only from the lecture, using the slide's own example when it has one; cover/agenda/end slides get a one-line explanation.
- [ ] **Step 4: Run** the two test files — Expected: PASS.
- [ ] **Step 5: Commit** "Slide notes: hub and MCP".

### Task 3: PDF viewer panel

**Files:**
- Create: `src/components/pack/SlideNotesPanel.tsx`, `tests/e2e/slidenotes.mjs`
- Modify: `src/components/PdfViewer.tsx`, `src/components/DocumentCard.tsx`, `src/app/(app)/lectures/[id]/page.tsx`, `src/components/pack/ReportButton.tsx`, `src/i18n/ar.json`, `src/i18n/en.json`

**Interfaces:**
- Consumes: `PackView.slideNotes`, `SlideNote`.
- Produces: `DocumentItem.slideNotes?: { lectureId: string; slides: SlideNote[] }`; `PdfViewer` prop `slideNotes?` of the same type; `SlideNotesPanel({ lectureId, slides, page, pages, onGo }: { …; onGo: (page: number) => void })`. Markup hooks: toggle `[data-slide-notes-toggle]` with `aria-expanded`, panel `[data-slide-notes]` with `data-page`, buttons `[data-slide-prev]` / `[data-slide-next]`.

- [ ] **Step 1: Failing e2e** `tests/e2e/slidenotes.mjs` (fresh DB): admin uploads a 3-page PDF fixture to a lecture, hub `pack part … slideNotes` with entries for pages 1 and 2 (page 2's explanation contains `<img src=x onerror=alert(1)>` and `$x^2$`); student opens the lecture: toggle visible on that document only; click → panel shows «الشريحة 1 من 3» and page 1's title; panel «التالية» → viewer page box reads 2 and panel shows page 2 with the `<img` text literal, no `img` in the panel, a `.katex` present; viewer next arrow → page 3 shows «لا يوجد شرح لهذه الشريحة»; panel next disabled at 3; reload keeps the panel open; a report on page 2 reaches `/manage/reports` with part «ترجمة وشرح الشريحة»; a context whose `localStorage` throws still opens the panel. Screenshots (ar/en) when a folder is given.
- [ ] **Step 2: Run** on a fresh dev server — Expected: FAIL at the toggle.
- [ ] **Step 3: Implement** the panel (header + `AiLabel`, translation and explanation through `SummarySheet`, `ReportButton` part `SLIDE_NOTE` itemId page, prev/next), the toggle and open state in `PdfViewer`, pass-through in `DocumentCard`, page wiring, i18n keys.
- [ ] **Step 4: Run** the e2e and `npm test` (i18n keys) — Expected: PASS.
- [ ] **Step 5: Commit** "Slide notes: PDF viewer panel".

### Task 4: Skills, docs, verify

**Files:** `.claude/skills/process-pending/SKILL.md`, `add-lecture`, `regenerate`, `fix-reports`, `README.md`, `PROGRESS.md`

- [ ] Step 1: process-pending writes `slide-notes.json` for every lecture (read every page: `hub pdf`, page text, page images for formulas); regenerate accepts "slide notes"; fix-reports: `SLIDE_NOTE` item = page; README parts list + e2e row; PROGRESS line.
- [ ] Step 2: `next build`; fresh DBs: `phase1`, `phase3`, `summary`, `slidenotes`; `npm test`, tsc, eslint — Expected: all pass.
- [ ] Step 3: self-review against Review Focus; commit "Slide notes: skills and docs"; push the branch; ask the admin before merging. Content for CST1 is written and previewed locally in parallel, published only after the merge is live.
