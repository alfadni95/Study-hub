# Course Files Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Course files" section per course (documents and links that belong to the whole course),
read in the site's PDF viewer with page memory; then move the IMS textbook into it.

**Architecture:** A course file is a `Resource` with `courseId` set and `lectureId` null. The
viewer, `DocumentPosition`, PowerPoint conversion, PDF optimisation and `/api/files` are reused.
The rules live in `src/lib/services/content.ts` and `attach.ts`; actions, API and pages stay thin.

**Tech Stack:** Next.js (see AGENTS.md), Prisma 7 + SQLite, next-intl, vitest, Playwright (e2e).

**Spec:** `docs/superpowers/specs/2026-11-22-course-files-design.md`

## Global Constraints

- Every user-facing text goes in both `src/i18n/ar.json` and `src/i18n/en.json`.
- Logical CSS classes only (`ms-`, `pe-`, `start-`…).
- Rules in `src/lib/services/*` take an explicit `actor`; `src/lib/actions/*` stay thin.
- Course file kinds: DOCUMENT (pdf, ppt, pptx) and LINK only; any other upload → 415.
- Viewing: any logged-in user. Managing: `canManage(actor, courseId)`.
- No `!` non-null assertions to silence a now-nullable `lectureId`; handle it.
- Existing lecture behaviour must not change.

## Review Focus

1. A lecture-only action (media progress, notes, video merge) given a course file's id → must refuse with not-found, not crash. (Task 2 test.)
2. Moving or deleting a course file through the lecture form path (a `lectureId` that doesn't own it) → nothing changes. (Task 2 test.)
3. An upload request that names two targets, or none → 400. (Task 2 test.)
4. Deleting a course → its course files' stored files leave the disk. (Task 2 test.)
5. A course file being converted (PowerPoint) → the course page shows "processing" and refreshes, without a broken viewer. (Task 4 e2e uses a PDF only; the student page reuses `DocumentCard`'s existing PROCESSING branch — reviewer checks by reading.)

---

### Task 1: Schema: a resource belongs to a lecture or a course

**Files:**
- Modify: `prisma/schema.prisma` (models `Resource`, `Course`)
- Create: `prisma/migrations/<timestamp>_course_files/migration.sql` (generated)
- Modify: every file `npx tsc --noEmit` flags after the change (expected: `src/lib/services/study.ts`, `notes.ts`, `home.ts`, `content.ts`, `uploads.ts`, `videoMerge.ts`, `src/lib/videoMerge.ts`, `src/lib/adminApi.ts`, pages under `src/app/(app)`)

**Interfaces:**
- Produces: `Resource.lectureId: string | null`, `Resource.courseId: string | null`, relations `Resource.course`, `Course.files`.

- [ ] **Step 1:** In `Resource`: `lectureId String?`, `lecture Lecture? @relation(...)` (keep cascade), add `courseId String?`, `course Course? @relation(fields: [courseId], references: [id], onDelete: Cascade)`, `@@index([courseId, position])`. In `Course`: `files Resource[]`.
- [ ] **Step 2:** `npx prisma migrate dev --name course_files` → a new migration; existing rows untouched (check the SQL copies `lectureId` for all rows).
- [ ] **Step 3:** `npx tsc --noEmit` → list of errors. Fix each so lecture-only paths treat a resource without `lectureId` as not found (`throw new NotFoundError()` / skip the row), never `!`.
- [ ] **Step 4:** `npx tsc --noEmit` → clean; `npm test` → all pass (no behaviour change yet).
- [ ] **Step 5:** Commit `Resources can belong to a course (schema only)`.

### Task 2: Course file rules, uploads, access and page memory

**Files:**
- Modify: `src/lib/services/content.ts`, `src/lib/services/attach.ts`, `src/lib/services/study.ts`, `src/app/api/upload/route.ts`, `src/app/api/files/[id]/route.ts`, `src/lib/adminApi.ts` (callers of `handleFileUpload`), `src/lib/services/uploads.ts` (caller of `nextPosition`), `src/lib/actions/manage.ts` (callers of `reorderResources`)
- Test: `tests/course-files.test.ts` (new)

**Interfaces:**
- Produces (in `content.ts`):
  - `type ResourceOwner = { lectureId: string } | { courseId: string }`
  - `nextPosition(owner: ResourceOwner): Promise<number>`
  - `listCourseFiles(courseId: string): Promise<Resource[]>` — ordered by position, createdAt.
  - `addCourseLink(actor: Actor, courseId: string, input: { label: string; url: string }): Promise<Resource>`
  - `reorderResources(actor: Actor, owner: ResourceOwner, ids: string[]): Promise<void>` — only rows of that owner move.
  - `deleteResource(actor, resourceId)` — permission via lecture (`lectureForEdit`) or course (`assertCanManage`).
  - `deleteCourse` also collects `{ courseId }` resources' stored files.
- Produces (in `attach.ts`): `type UploadTarget = { lectureId: string } | { assignmentId: string } | { courseId: string }`; `handleFileUpload(user, request, target: UploadTarget): Promise<Response>`. Course uploads accept pdf/ppt/pptx → DOCUMENT (conversion and `queuePdfOptimization` as for lectures).
- `/api/upload` reads `lectureId` / `assignmentId` / `courseId`; exactly one, else 400.
- `/api/files/[id]`: a resource with `courseId` is visible to any logged-in user.
- `study.saveDocumentPage`: accepts a course file for any logged-in user.

- [ ] **Step 1: Write the failing tests** in `tests/course-files.test.ts` (same helpers and request style as `tests/files.test.ts`):
  - `staff upload a PDF to a course: a DOCUMENT with courseId, no lectureId, READY, optimize-pdf queued`
  - `a PowerPoint course file is PROCESSING with a convert-pptx job`
  - `audio for a course → 415, no resource, nothing in uploads`
  - `a student → 403; another course's instructor → 403; the course's instructor → 200`
  - `two targets or none → 400; unknown course → 404`
  - `a logged-in student reads a course file (200); no session → 401`
  - `a student's page in a course file is saved (DocumentPosition page 5)`
  - `addCourseLink: staff add a LINK with courseId; a student → ForbiddenError`
  - `reorderResources with the course owner swaps two course files; with a lecture owner it leaves them`
  - `deleteResource: a student → ForbiddenError; staff delete removes the file from disk`
  - `deleting the course removes its course files from disk`
  - `saveMediaProgress and createNote with a course file's id → NotFoundError`
- [ ] **Step 2:** `npx vitest run tests/course-files.test.ts` → FAIL (no `courseId` target, no `addCourseLink`).
- [ ] **Step 3:** Implement the interfaces above; update existing callers (`handleFileUpload(user, req, { lectureId })`, `{ assignmentId }`, `nextPosition({ lectureId })`, `reorderResources(actor, { lectureId }, ids)`).
- [ ] **Step 4:** `npx vitest run tests/course-files.test.ts` → PASS; `npm test` → all pass; `npx tsc --noEmit` clean.
- [ ] **Step 5:** Commit `Course files: rules, uploads, access and page memory`.

### Task 3: Admin API and `tools/hub`

**Files:**
- Modify: `src/lib/adminApi.ts`, `src/app/api/admin/v1/[...path]/route.ts` (export `DELETE`), `tools/hub`, `README.md` (hub commands, if listed)
- Test: `tests/admin-api.test.ts`

**Interfaces:**
- Consumes: `listCourseFiles`, `addCourseLink`, `deleteResource`, `handleFileUpload(user, req, { courseId })`.
- Routes: `GET courses/:idOrCode/files` → `[{ id, kind, label, url, status }]`; `POST courses/:idOrCode/files` (multipart or JSON `{ label, url }`); `DELETE courses/:idOrCode/files/:resourceId` (404 unless the resource's `courseId` is that course).
- CLI: `hub files <course>`, `hub file add <course> <file>...`, `hub file link <course> <label> <url>`, `hub file delete <course> <resourceId>`.

- [ ] **Step 1: Failing tests** in `tests/admin-api.test.ts` (add `"DELETE"` to `Method`):
  - `course files: upload a PDF by course code, add a link, list both in order, delete the link`
  - `deleting a file through another course → 404, the file stays`
- [ ] **Step 2:** `npx vitest run tests/admin-api.test.ts` → FAIL.
- [ ] **Step 3:** Implement the routes and the CLI commands (usage text lines next to `hub upload`).
- [ ] **Step 4:** Tests pass; `npm test`, `npx tsc --noEmit`, `npx eslint src tests` clean.
- [ ] **Step 5:** Commit `Course files from Claude Code: admin API and hub commands`.

### Task 4: Course page and course management page

**Files:**
- Modify: `src/app/(app)/courses/[id]/page.tsx`, `src/app/(app)/manage/courses/[id]/page.tsx`, `src/components/DocumentCard.tsx`, `src/components/PdfViewer.tsx`, `src/lib/actions/manage.ts` (`addLink`, `moveResource` take `lectureId` or `courseId`), `src/i18n/ar.json`, `src/i18n/en.json`
- Test: `tests/e2e/course-files.mjs` (new), README test table row

**Interfaces:**
- `PdfViewer({ fileUrl, resourceId, initialPage, notes = true })` — `notes={false}` hides the note button.
- `DocumentItem` gains `notes?: boolean`.
- i18n: `course.files` = "ملفات المادة" / "Course files"; `manage.courseFilesUpload` = "ملفات (PDF، PowerPoint)" / "Files (PDF, PowerPoint)".

- [ ] **Step 1: Failing e2e** `tests/e2e/course-files.mjs` (same structure as `phase1.mjs`): admin creates a course, uploads `fixtures/slides.pdf` and adds a link in the "Course files" section of `/manage/courses/[id]`; a student joins by invite, opens `/courses/[id]`: `#files` shows 1 document card and 1 link, the progress reads 0 of 0; opens the card, canvas renders, no note button in `#files`; next page → 2; reload, open the card → page input is 2; the file URL gives 401 to an anonymous visitor; no side scroll at phone width; no page errors.
- [ ] **Step 2:** Run it against a fresh site → FAIL (no section).
- [ ] **Step 3:** Course page: `<section id="files">` after the lecture list, only when `listCourseFiles` returns rows; documents as `DocumentCard` (collapsed, `notes: false`, `initialPage` from `DocumentPosition`), links like the lecture page's `#links`; `AutoRefresh` while one is PROCESSING. Manage page: "Course files" section after lectures with the lecture page's row controls (icon, label, status, up/down, delete), `UploadField url=/api/upload?courseId=… accept=".pdf,.ppt,.pptx"`, add-link form with hidden `courseId`.
- [ ] **Step 4:** e2e passes on a fresh site; `npm test` (i18n key test), `tsc`, `eslint` clean.
- [ ] **Step 5:** Commit `Course files section on the course page and its management page`.

### Task 5: Verify, ship, move the textbook

- [ ] **Step 1:** `npm test`, `npx tsc --noEmit`, `npx eslint src tests`, `npx next build`.
- [ ] **Step 2:** For each of `phase1.mjs`, `phase2.mjs`, `course-files.mjs`: fresh `DATA_DIR`, `npx prisma migrate deploy`, `next start`, run → "passed".
- [ ] **Step 3:** Update `PROGRESS.md` (one line under done work), commit, merge `course-files` into `main`, push (deploys).
- [ ] **Step 4:** Wait until `tools/hub files IMS` answers (new route live), then `tools/hub file add IMS "<Bentley … (4th ed).pdf>"` → `tools/hub files IMS` shows it READY.
- [ ] **Step 5:** `tools/hub lecture set cmwsbfmwk000o01nxkb0v08gd --draft`; `tools/hub lectures IMS` shows Lecture 0 as draft. Tell the admin to delete it from its management page.
