# Redesign, Phase 3 (the remaining pages) — plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Tick the boxes as you go.

**Goal:** Account, search, notifications, revision, downloads, login, invite, manage and admin in the new look.

**Architecture:** Mostly markup. Shared looks go to `globals.css` (`.fold`); the question and the card
become components used by both the lecture page and revision. Search hits and notifications gain the course's id so a
page can show its colour.

**Spec:** `docs/superpowers/specs/2026-12-21-redesign-design.md` (Phase 3 decisions)

## Global constraints

- No change to content, progress, the database, the admin API or `tools/hub`. Old links keep working.
- Every text in both `ar.json` and `en.json`; logical CSS classes; dates through `src/lib/dates.ts`.
- Colour means a course, except on the login screen. Status is always written in words too.
- Manage and admin keep the order of their parts.

## Review focus

- Long names without spaces, on a 360 px phone, on every page touched.
- A search hit or a notification whose course has no colour yet, or whose lecture was hidden.
- Revision with one question only; «again» on the last card; retrying the wrong ones.
- Account page in a browser that cannot do phone notifications, or has blocked them.
- Login with both fields wrong, in dark mode, and on a short screen with the keyboard open.

### Task 1: Account, search, notifications

**Files:** `settings/page.tsx`, `search/page.tsx`, `notifications/page.tsx` + `NewMark.tsx`, `PushCard.tsx`, `src/lib/search.ts`,
`src/lib/services/notifications.ts`, `globals.css`; tests `tests/search.test.ts`, `tests/notifications.test.ts`, `tests/e2e/pages.mjs`.

**Produces:** `Hit = { refId, lectureId, courseId, code, number, title, snippet }`; `.fold` (a `<details>`).

- [x] Unit: a hit names its course, number and short title; a notification carries its course's id
- [x] Browser: the account page is under a screen and a half; language, theme and password work from it; a wrong
  current password is reported; my courses show their colours; search hits and notifications show the tag and uncut
  titles; «جديد» survives the bell going to zero and is gone on the next visit

### Task 2: Revision and downloads

**Files:** create `src/components/pack/QuizOptions.tsx`, `src/components/pack/CardFace.tsx`; modify `QuizPlayer.tsx`, `FlashcardPlayer.tsx`,
`RevisionPlayer.tsx`, `revision/page.tsx`, `downloads/page.tsx`, `DownloadsList.tsx`; tests in `pages.mjs`, `offline.mjs`.

- [x] Browser: titles uncut with what each lecture holds; right and wrong are marked by an icon too; «again» is not a
  danger button and brings the card back; progress moves; the result names each lecture in full; a saved file shows its
  course's tag

### Task 3: Login and invite

**Files:** create `src/components/Traces.tsx`; modify `(public)/layout.tsx`, `login/page.tsx`, `invite/[token]/page.tsx`, `not-found.tsx`.

- [x] Browser: six traces, hidden from screen readers; the form is on the first screen of a small phone; a wrong
  password is reported; a used-up invite leads to login; nothing about the courses is in the page

### Task 4: Manage and admin

**Files:** every page under `manage/` and `admin/`, `PastePartForm.tsx`.

- [x] Browser: lecture and assignment titles uncut; parts in the same order as before; every other script still passes

### Task 5: Check everything

- [x] `npm test`, `npx tsc --noEmit`, `npx eslint src tests`; every `tests/e2e/*.mjs`; both themes and languages;
  `PROGRESS.md`, `SPEC.md`, `README.md`; commit, push
