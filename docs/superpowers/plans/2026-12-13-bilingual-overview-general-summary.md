# Bilingual overview and general summary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the lecture overview in Arabic and English with a switch, and add a «ملخص عام» (general summary) section with its own ✦ shortcut.

**Architecture:** Two optional pack parts, `generalSummary` (text in a tiny line format) and `translation` (the overview and general summary in the other language), validated in `src/lib/pack.ts`, stored on `StudyPack`, published by `tools/hub` and the MCP tools. The lecture page renders both versions on the server and a small client switch shows one, remembering the choice on the device.

**Tech Stack:** Next.js 16, Prisma 7 + SQLite, next-intl, vitest, Playwright e2e scripts.

**Spec:** `docs/superpowers/specs/2026-12-13-bilingual-overview-general-summary-design.md`

## Global Constraints

- Part names: `generalSummary`, `translation`. Neither is in `REQUIRED_PARTS`; adding or removing them never changes READY.
- `generalSummary`: plain text, at most 900 words, at least one line starting `## `; lines `## ` = heading, `- ` = bullet, others = paragraph, `$...$` maths. Never rendered as HTML.
- `translation`: `{ lang: "ar" | "en", objectives, summary, generalSummary? }`; `objectives` and `summary` required, same limits as the main ones (3–6 items ≤ 300 chars; ≤ 80 words).
- Names: `pack.generalSummary` = «ملخص عام» / "General summary"; section id `general-summary`; report part `GENERAL_SUMMARY`, `admin.parts.GENERAL_SUMMARY` = «ملخص عام» / "General summary".
- Card and shortcut order: overview, general summary, board, infographic, mind map, quiz, flashcards.
- Switch: «ع | EN»; opens in the site's language if that version exists, else the slides' language; choice kept in `localStorage` key `packLang` (wrapped in try/catch), shared by both cards; shown only when a translation exists.
- Hub files: `general-summary.md`, `translation.json`.
- Every text in both `ar.json` and `en.json`; logical CSS classes; Arabic version `dir="rtl"`, English `dir="ltr"`.
- Verify with `npm test`, `npx tsc --noEmit`, `npx eslint src tests`, and after `next build` on fresh DBs: `phase1`, `phase3`, `visuals`, `summary`.

## Review Focus

- A general summary with `<script>` or `<img onerror>` text shows it as plain text, never runs it.
- A translation with 7 objectives or an 81-word summary is refused with `translation.objectives…` / `translation.summary…` messages and nothing is stored.
- A pack with a translation but no general summary shows the overview switch and no general-summary card or shortcut.
- With localStorage blocked (throws), the page still shows the site-language version and the switch still works.
- A report sent while the Arabic version is shown keeps the Arabic excerpt and `itemId` "ar", so fix-reports knows which version to fix.

---

### Task 1: Rules, storage, service

**Files:**
- Modify: `src/lib/pack.ts`, `prisma/schema.prisma` (+ migration), `src/lib/services/packs.ts`, `src/lib/search.ts`
- Test: `tests/pack-summary.test.ts` (new)

**Interfaces:**
- Produces: `type Translation = { lang: "ar" | "en"; objectives: string[]; summary: string; generalSummary?: string }`; `Pack` gains `generalSummary?: string; translation?: Translation`; `PACK_PARTS` gains both; `LIMITS.generalSummaryWords = 900`.
- Produces: `PackView` gains `generalSummary: string | null; translation: Translation | null`; `getPackRaw` returns both; `REPORT_PARTS` gains `"GENERAL_SUMMARY"`.
- Columns: `StudyPack.generalSummary String?`, `StudyPack.translation String?` (JSON).

- [ ] **Step 1: Write the failing tests** in `tests/pack-summary.test.ts`:
  - `validatePack({ generalSummary: "## A\n- b $x$" }, { partial: true })` ok; a text with no `## ` line → error starting `generalSummary:`; 901 words → `generalSummary: must be at most 900 words (it has 901)`.
  - translation: `lang: "fr"` → `translation.lang: must be "ar" or "en"`; 7 objectives → `translation.objectives: must have 3 to 6 items (it has 7)`; 81-word summary → `translation.summary: must be at most 80 words (it has 81)`; missing summary → `translation.summary: must not be empty`; a bad `generalSummary` inside → `translation.generalSummary: …`.
  - a full pack plus both parts → READY; `putPack` partial with only `translation` on a READY lecture keeps READY; on a PENDING lecture does not make it READY.
  - `getPack` returns `generalSummary` and `translation`; `getPackRaw` returns both.
  - a student report `GENERAL_SUMMARY` stores the general summary's first 500 chars as excerpt; with `itemId: "ar"` (translation lang) the excerpt comes from the translation; same for `SUMMARY` with `itemId: "ar"`.
  - search: after putting a translation with the word «المستشعر», `search` for it finds the lecture.
- [ ] **Step 2: Run** `npx vitest run tests/pack-summary.test.ts` — Expected: FAIL (unknown part).
- [ ] **Step 3: Implement.** In `pack.ts` move the objectives and summary checks into `checkObjectives(value, at, errors)` / `checkSummary(value, at, errors)` (at = `"objectives"` or `"translation.objectives"`) and add `checkGeneralSummary(value, at, errors)`; validate `translation` with them. Schema + `npx prisma migrate dev --name bilingual_summary` + `npx prisma generate`. In `packs.ts`: store both (translation as JSON), add both columns to `hasAnyPart`, view/raw fields, excerpt rule (`itemId === translation.lang` → translation text), re-index when either changes. `indexLecture` adds the general summary and the translation's objectives, summary and general summary.
- [ ] **Step 4: Run** `npx vitest run tests/pack-summary.test.ts tests/pack.test.ts tests/pack-services.test.ts tests/search.test.ts` — Expected: PASS (update any existing test that lists `PACK_PARTS` verbatim; ledger it).
- [ ] **Step 5: Commit** "Bilingual overview and general summary: rules, storage and service".

### Task 2: tools/hub and MCP

**Files:** `tools/hub`, `src/lib/mcp.ts`, `src/lib/mcpRules.ts`; Test: `tests/admin-api.test.ts`, `tests/mcp.test.ts`

**Interfaces:** Consumes Task 1's parts through the existing `PUT|PATCH lectures/:id/pack`.

- [ ] **Step 1: Failing tests:** admin API `PATCH lectures/:id/pack` with `{ generalSummary, translation }` → 200 and `GET` returns them; `get_rules` text contains `generalSummary` and `translation`.
- [ ] **Step 2: Run** them — Expected: FAIL on the rules text.
- [ ] **Step 3: Implement:** hub `PARTS`, `PART_FILES` (`general-summary.md`, `translation.json`), `TEXT_PARTS` += `generalSummary`, help text, `pack get -o` writes both; MCP descriptions list the parts; `mcpRules` gets the content rules from the spec.
- [ ] **Step 4: Run** the two test files and a manual `tools/hub pack part <id> generalSummary <file> --dry-run` against a dev server — Expected: PASS / "ok".
- [ ] **Step 5: Commit** "Bilingual overview and general summary: hub and MCP".

### Task 3: Lecture page

**Files:**
- Create: `src/components/pack/SummarySheet.tsx` (server: renders the line format with `MathText`), `src/components/pack/LanguageSwitch.tsx` (client), `tests/e2e/summary.mjs`
- Modify: `src/app/(app)/lectures/[id]/page.tsx`, `src/components/pack/ReportButton.tsx` (part `GENERAL_SUMMARY`), `src/i18n/ar.json`, `src/i18n/en.json`

**Interfaces:**
- `LanguageSwitch({ versions: { lang: "ar" | "en"; content: ReactNode }[]; initial: "ar" | "en" })`: one version → no switch; buttons `data-lang="ar|en"` with `aria-pressed`; on change writes `packLang` and dispatches `window` event `pack-lang`; listens for it so both cards follow; reads `packLang` after mount.
- Each version's content is wrapped in `<div lang dir data-version="ar|en">` and carries its own `ReportButton` with `itemId` = that version's lang only for the translation.

- [ ] **Step 1: Failing e2e** `tests/e2e/summary.mjs` (fresh DB): admin creates token, course, lecture; hub `pack part` a general summary containing `<img src=x onerror=alert(1)>` and a translation (lang ar); student (site in Arabic) sees shortcuts in order «نظرة عامة», «ملخص عام»; overview opens in Arabic (`[data-version=ar]` visible); pressing `EN` shows English and the general summary card switches too; reload keeps EN; the `<img` text is shown literally and no `img` element is inside `#general-summary`; a report on the general summary while in Arabic reaches `/manage/reports` with the Arabic excerpt; a context with `localStorage` throwing (init script) still renders and switches. Screenshots when a folder is given.
- [ ] **Step 2: Run** `node tests/e2e/summary.mjs` on a fresh dev server — Expected: FAIL at the shortcut.
- [ ] **Step 3: Implement** the two components, the page cards/shortcut, i18n keys (`pack.generalSummary`, `pack.switchLanguage`, `admin.parts.GENERAL_SUMMARY`).
- [ ] **Step 4: Run** the e2e and `npm test` (i18n keys) — Expected: PASS.
- [ ] **Step 5: Commit** "Bilingual overview and general summary: lecture page".

### Task 4: Skills, docs, verify

**Files:** `.claude/skills/process-pending/SKILL.md`, `regenerate/SKILL.md`, `fix-reports/SKILL.md`, `README.md`, `PROGRESS.md`

- [ ] Step 1: content rules and files in the skills (generate both for every lecture; fix-reports: `itemId` ar/en tells which version); README parts list + e2e row; PROGRESS line.
- [ ] Step 2: `next build`; fresh DBs: `phase1`, `phase3`, `visuals`, `summary`; `npm test`, tsc, eslint — Expected: all pass.
- [ ] Step 3: self-review against Review Focus; commit "Bilingual overview and general summary: skills and docs"; push the branch; ask the admin before merging.
