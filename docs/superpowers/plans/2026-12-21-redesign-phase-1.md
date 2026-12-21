# Redesign Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** The new look, navigation, Home, Courses, Course page and Assignments.

**Architecture:** Existing class names (`.card`, `.btn`, `.chip`…) keep their meaning and get new values, so
untouched pages follow. Pure logic (signal, titles, days, grouping) lives in small tested modules in
`src/lib`; one service gives the shell, Home and Courses the same per-course progress.

**Tech Stack:** Next.js 16 server components, Tailwind 4, next-intl, Prisma/SQLite, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-21-redesign-design.md`

## Global Constraints

- Every text in both `src/i18n/ar.json` and `en.json`; logical CSS classes only; dates through `src/lib/dates.ts`.
- No new database columns. Hooks used by the browser tests stay (`data-resume`, `data-status`, `data-watched`,
  `data-pack`, `data-unread`, `data-revision`, `header a[href='/notifications'][data-bell]`, `main a[aria-label=رجوع]`).
- Ink text on channel colours in both themes. Tap targets at least 44px.

## Review Focus

1. A course with 0, 1 or 20 lectures: the signal draws, nothing divides by zero or overlaps → Task 1.
2. Lectures done out of order (1 and 3): only their stretches are solid → Task 1.
3. A title that is only «Lecture 3», or starts with another lecture's number: shown as stored → Task 1.
4. Nine overdue items: what is due next still shows on Home → Task 2.
5. A deadline at 23:59 or 00:30 Riyadh time lands on the right day → Task 2.

### Task 1: Signal, titles, channels

**Files:** Create `src/lib/signal.ts`, `src/lib/lectureTitle.ts`, `src/lib/services/courseCards.ts`; test `tests/signal.test.ts`, `tests/course-cards.test.ts`.

**Produces:**
- `CHANNELS = 6`; `signalY(channel: number, x: number): number` (0 top – 100 bottom)
- `signalPoints(count: number): number[]` (x of each lecture, 0–1); `signalPath(channel, from, to): string` (600×100 box)
- `donePath(channel: number, done: boolean[]): string`
- `shortTitle(title: string, number: number): string`
- `courseChannels(): Promise<Record<string, number>>` (rank by `createdAt`, modulo 6)
- `courseCards(user): Promise<CourseCard[]>` with `{ id, code, title, channel, mine, lectures: { id, number, title, done }[] }`

- [ ] Tests: points for 0 → `[]`, 1 → `[0.5]`, 20 → increasing within 0–1; `donePath(1, [true,false,true])` has two `M`; all done reaches x=600; none done → `""`; `signalY` stays within 0–100 for all channels
- [ ] Tests: `shortTitle("Lecture 6 Stability", 6)` → `Stability`; `"Lecture 1 : Intro"`, `"المحاضرة 2: التأخير"`, `"Lecture 5  Mechanical"` stripped; `"Lecture 3"`, `"Lecture 2: X"` for number 3, `"Lecture 12: X"` for number 1 → unchanged
- [ ] Tests: channels keep their value when a course is added or reordered; drafts are not in `lectures`; `done` is per user
- [ ] Run (fail), implement, run (pass), commit

### Task 2: Days, Home data, assignment groups

**Files:** Modify `src/lib/dates.ts`, `src/lib/services/home.ts`, `src/lib/services/packs.ts`; create `src/lib/assignmentGroups.ts`; test `tests/dates.test.ts`, `tests/home.test.ts`, `tests/assignment-groups.test.ts`.

**Produces:**
- `riyadhDay(date: Date): string` (`2026-12-21`); `nextDays(now: Date, count: number, locale: string): { key: string; weekday: string; day: string }[]`
- `homeData` adds `week` (pending, due from now to the end of the 7th day, uncapped), `moreOverdue: number`, `resume.courseId`; `deadlines` = up to 2 most recent overdue, then up to 5 upcoming
- `groupByDue(items, now)` → `{ overdue, week, later, done }` (overdue and done most recent first)
- `packCounts(lectureIds: string[]): Promise<Record<string, { quiz: number; flashcards: number }>>`

- [ ] Tests: `2026-12-21T20:59Z` → 21st, `21:30Z` → 22nd; seven keys from today; Latin digits in Arabic; nine overdue + one upcoming → upcoming present, `moreOverdue` 7; groups at the day-7 boundary
- [ ] Run (fail), implement, run (pass), commit

### Task 3: Look and navigation

**Files:** Modify `package.json` (`@fontsource/alexandria`), `src/app/globals.css`, `src/app/layout.tsx`, `src/components/{AppShell,NavLink,Icon,PageTitle}.tsx`, `src/app/(app)/settings/page.tsx`, `src/app/(app)/manage/page.tsx`, `src/app/(public)/layout.tsx`, `public/manifest.webmanifest`, `public/icons/*`; create `src/components/{Logo,Signal,CourseTag}.tsx`.

**Produces:** `<Signal channel lectures size="tile|hero|full" />`, `<CourseTag courseId code />`, CSS `[data-ch="0".."5"]` setting `--ch`, classes `.field` (channel surface), `.tag`, `.rows`; `data-wide` on a page's wrapper lifts `main` from 48rem to 77rem.

- [ ] Rail from `lg` (1024px) with my courses and progress; phone header with logo, search, bell; bottom tabs; log out and admin link reachable from the account and manage pages
- [ ] Build passes, existing unit tests pass, commit

### Task 4: Home, Courses, Course page, Assignments

**Files:** Modify the four pages, `src/components/DeadlineItem.tsx`, `src/i18n/{ar,en}.json`; test `tests/e2e/redesign.mjs`.

- [ ] Browser test (phone 390, laptop 1440, Arabic and English): no sideways scroll; no lecture title cut on the course page; signal points equal published lectures and link to them; ticking a lecture done fills its point; hero opens the place left; week strip shows a deadline on its day; rail lists my courses at 1440 and is absent at 390; log out works from the account page
- [ ] Implement, run, commit

### Task 5: Check everything

- [ ] `npm test`, `npx tsc --noEmit`, `npx eslint src tests`; every `tests/e2e/*.mjs` on a fresh database; screenshots of all pages in both themes and languages; `PROGRESS.md`, `SPEC.md` §7–8, `README.md` test table; commit, push
