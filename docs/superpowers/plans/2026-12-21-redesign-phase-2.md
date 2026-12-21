# Redesign Phase 2 (lecture page) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The lecture page becomes four tabs instead of one long scroll, with the lecture's own material beside the other tabs on wide screens.

**Architecture:** The server still renders every part; a small client component (`LectureTabs`) decides which pane shows and opens the right one for a link (`#quiz`), a note or «انظر الشريحة 11». Generated HTML (explanation, board, mind map) opens over the whole screen in a `<dialog>`. No change to services' data, the database, the admin API or `tools/hub`.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind 4, next-intl, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-21-redesign-design.md` (section «Phase 2 decisions»)

## Global Constraints

- Every text in both `src/i18n/ar.json` and `en.json`; logical CSS classes only; Latin digits.
- Old links keep opening the right place: `#watch #listen #slides #links #pack-overview #general-summary #explainer #board #infographic #mindmap #quiz #flashcards #homework #notes #discussion`.
- The generated HTML stays in `sandbox="allow-scripts allow-popups"` (never `allow-same-origin`).
- Every generated part keeps its «مولّد بالذكاء الاصطناعي» mark and its report button.
- Two columns from 1280px (`xl`), like Home.

## Review Focus

1. A lecture with only some parts (no pack; only a pack; no files): no empty tab, no empty column → Task 2.
2. New posts are not marked read until the student actually sees them → Task 3.
3. A viewer in a hidden tab must not lose its page, its loaded PDF or the playing recording → Task 1.
4. «انظر الشريحة 11» from a quiz on a laptop: the question stays where it is → Task 2.
5. A reload, or Back from another page, returns to the tab the student was on → Task 2.

### Task 1: Parts that can be hidden, and full-screen reading

**Files:** Modify `src/components/studyBus.ts`, `PdfViewer.tsx`, `NotesPanel.tsx`, `pack/BoardFrame.tsx`, `pack/QuizPlayer.tsx`, `pack/FlashcardPlayer.tsx`.

**Produces:**
- `reveal(element: Element | null): void` and `onReveal(handler: (element: Element) => void): () => void` in `studyBus.ts`; `jumpTo` and the notes box call `reveal` before scrolling, and do not scroll to something already on screen
- `PdfViewer` ignores a width of 0 (hidden tab), has a full-screen button where the browser supports it, and opens «ترجمة وشرح» unless the student closed it on this device
- `BoardFrame` opens a full-screen `<dialog>` with the part's name and a close button; closing keeps the page inside it as the student left it

### Task 2: Tabs and layout

**Files:** Create `src/components/LectureTabs.tsx`; modify `src/app/(app)/lectures/[id]/page.tsx`, `src/app/globals.css`, i18n; test `tests/e2e/lecture.mjs`.

**Produces:** `<LectureTabs channel tabs={{ key: "lecture" | "learn" | "train" | "talk"; label: string; badge?: number; content: ReactNode }[]} />`; hash `#learn` etc. kept in the address with `replaceState`.

- [ ] Browser test (390 and 1440, Arabic and English): four tabs, one pane at a time on a phone; the page at rest is under two and a half screens; each old link opens its tab and shows its part; a tab survives a reload; a note asked for on the player opens the notes with its time; «انظر الشريحة» goes to the slide on a phone and leaves the question in place on a laptop; the slide does not reload after a visit to another tab; the explanation opens over the screen, closes, and keeps what was typed in it; no sideways scroll; lectures without a pack or without files show no empty tab

### Task 3: Discussion read marks

**Files:** Modify `src/components/discussion/Discussion.tsx`, the lecture page; test in `tests/e2e/lecture.mjs`.

- [ ] Opening the lecture leaves the unread badge; opening the discussion tab clears it; the tab shows how many are new; polling stops while the discussion is not on screen

### Task 4: Check everything

- [ ] `npm test`, `npx tsc --noEmit`, `npx eslint src tests`; every `tests/e2e/*.mjs`; screenshots in both themes and languages; `PROGRESS.md`, `SPEC.md`, `README.md`; commit, push
