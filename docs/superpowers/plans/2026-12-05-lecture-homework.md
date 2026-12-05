# Homework on the Lecture Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show each lecture's homework at the bottom of its lecture page: the problem pages in the slide viewer, then a small line with the time left and the due date.

**Architecture:** `listAssignments` gains a `lectureId` filter (same visibility rules); a server component `LectureHomework` renders the section with the existing `DocumentCard` (page memory and notes off) and the existing "done" action. Contents come from the `add-assignment` skill, which cuts the problem pages into a PDF.

**Tech Stack:** Next.js 16 (read AGENTS.md), Prisma 7 + SQLite, next-intl, vitest, Playwright e2e scripts.

**Spec:** `docs/superpowers/specs/2026-12-05-lecture-homework-design.md`

## Global Constraints

- Rules in `src/lib/services/*` with an explicit actor; actions stay thin.
- Every text in both `src/i18n/ar.json` and `src/i18n/en.json`; logical CSS classes (`ms-`, `pe-`, `start-`).
- Dates only through `src/lib/dates.ts` (`countdown`, `deadlineStatus`, `formatDateTime`).
- Section id `homework`; heading and shortcut text `lecture.homework` = "الواجب" / "Homework"; viewer label `lecture.homeworkPages` = "صفحات الواجب" / "Homework pages".
- Before saying it works: `npm test`, `npx tsc --noEmit`, `npx eslint src tests`, e2e `phase1`, `phase2`, `homework` (plus `offline`, since `DocumentCard` changes) on fresh databases after `next build`.
- Merging to `main` deploys to the live site: only with the admin's go-ahead.

## Review Focus

- A homework whose attachment is PowerPoint or an image: shown as a download chip, never in the viewer.
- An overdue homework: still shown, its time left in the danger colour.
- Paging through homework pages must not call `saveDocumentPage` (no page memory for attachments).
- A homework saved "on this device" appears in My downloads under its lecture.
- Two homeworks on one lecture: both shown, soonest first; only the first viewer open.

---

### Task 1: Homework of one lecture (service) and a viewer without page memory

**Files:**
- Modify: `src/lib/services/assignments.ts` (`listAssignments` filter `lectureId?: string`; attachment file select adds `mime`, `size`)
- Modify: `src/components/PdfViewer.tsx` (prop `remember?: boolean`, default `true`; when false never calls `saveDocumentPage`), `src/components/DocumentCard.tsx` (`DocumentItem.remember?: boolean`, passed through)
- Test: `tests/assignments.test.ts`

**Interfaces:**
- Produces: `listAssignments(user, { lectureId })` → `AssignmentView[]` whose `attachments[].file` has `{ id, originalName, mime, size }`; `DocumentItem.remember`.

- [ ] **Step 1: Failing test** `"a lecture's homework: only its own, drafts for staff only, with file type and size"`: course with lectures L1, L2; published A1 (L1, PDF attachment), draft A2 (L1), published A3 (L2). Student: `listAssignments(student, { lectureId: L1 })` → titles `[A1]`, `attachments[0].file.mime === "application/pdf"`, `Number(size) > 0`. Admin: same call → `[A1, A2]` (soonest first).
- [ ] **Step 2:** run `npx vitest run tests/assignments.test.ts` → FAIL (A3/A2 present or `mime` undefined).
- [ ] **Step 3:** implement as listed above.
- [ ] **Step 4:** test passes; `npx tsc --noEmit` clean.
- [ ] **Step 5:** commit `Homework on the lecture page: service filter and viewer without page memory`.

### Task 2: The homework section on the lecture page

**Files:**
- Create: `src/components/LectureHomework.tsx` — `export async function LectureHomework({ assignments, now, offline }: { assignments: AssignmentView[]; now: Date; offline: OfflineContext })`
- Modify: `src/app/(app)/lectures/[id]/page.tsx` (load `listAssignments(user, { lectureId })`; section before `#discussion`; shortcut `{ href: "#homework", label: t("lecture.homework") }` when any), `src/i18n/ar.json`, `src/i18n/en.json`
- Test: `tests/e2e/homework.mjs`

**Interfaces:**
- Consumes: Task 1's `listAssignments` and `DocumentItem.remember`.
- Markup the e2e relies on: `section#homework`, each assignment `article[data-assignment=<id>][data-status=<deadlineStatus>]`, viewer `[data-resource]` inside it, due line `[data-due]` (text = countdown or `common.done`, then ` · ` + `formatDateTime`), done button `button[role=checkbox]` (same form/action as `DeadlineItem`), draft badge `common.draft` for staff.
- Per assignment, in order: title (+ draft badge), description (`MathText`), PDF attachments as `DocumentCard` (`id` = file id, `label` = `lecture.homeworkPages` (+ ` 2`, ` 3` when several), `pdfUrl` = `/api/files/<id>`, `originalUrl` = same `?download=1`, `status: "READY"`, `notes: false`, `remember: false`, `fileId`, `size`; open only for the first assignment's first PDF), other attachments and `submitUrl` as chips, then the small due line with the tick.

- [ ] **Step 1: Failing e2e** `tests/e2e/homework.mjs` (fresh DB, phone viewport, Arabic): admin creates course + lecture (`slides.pdf`), then on the course page two assignments related to that lecture: published "HW1" due in 47 h with `slides.pdf` and `week1.pptx` attached, draft "HW draft". Student (invite) opens the lecture:
  - shortcut `a[href="#homework"]` present; `section#homework` comes before `section#discussion`;
  - one article only (draft hidden), `data-status="upcoming"`, viewer canvas rendered inside it;
  - exactly one viewer in it (the PDF); the PowerPoint is a download chip (`a[href$="download=1"]` with "week1");
  - `[data-due]` contains "يوم" or "ساعة" and the formatted due date;
  - tick → after reload `data-status="done"` and `[data-due]` starts with "تم";
  - admin sees both articles, the draft with "مسودة".
- [ ] **Step 2:** run against a fresh server → FAIL (no `#homework`).
- [ ] **Step 3:** implement as listed.
- [ ] **Step 4:** e2e passes; `npm test` (i18n key test), `tsc`, `eslint` clean.
- [ ] **Step 5:** commit `Homework on the lecture page: section, shortcut and due line`.

### Task 3: Getting the contents, docs, verify

**Files:**
- Modify: `.claude/skills/add-assignment/SKILL.md` (always `--lecture`; cut the problem pages from the lecture PDF or the course reference with `qpdf <src> --pages . <from>-<to> -- <out>.pdf` and attach with `--file`; description = one-line pointer: problem numbers and pages), `README.md` (lecture page paragraph + e2e row), `PROGRESS.md` (one line)

- [ ] **Step 1:** edit the three files.
- [ ] **Step 2:** `next build`; on fresh databases `phase1`, `phase2`, `homework`, `offline`; `npm test`, `tsc`, `eslint`.
- [ ] **Step 3:** self-review of the branch against the Review Focus; commit `Homework on the lecture page: skill and docs`.
- [ ] **Step 4:** ask the admin before merging to `main` (it deploys live).
