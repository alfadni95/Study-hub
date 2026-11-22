# Course files — design

Status: waiting for the admin's approval (22 Nov 2026).

## Intent

Some material belongs to a whole course rather than one lecture: first of all the reference
textbook, later summaries or past papers. Today files can only hang off a lecture or an assignment,
so the IMS textbook (Bentley, *Principles of Measurement Systems*, 544 pages) was put in a stand-in
"Lecture 0". That inflates the course's progress count, shows the book as a lecture, and sent a
"new lecture" notification.

A **Course files** section on each course page fixes this. Students read files there in the site's
own PDF viewer, which remembers each student's page across devices. For a textbook read over a whole
term, that page memory is the point (the admin chose this over plain open/download).

First use: move the IMS textbook out of "Lecture 0" into the IMS course files.

## Goals

- The course page shows a **Course files** section (only when the course has files). Each document
  opens in the existing viewer (collapsed card, same as on a lecture page) with "Download original".
  The student's last page is remembered.
- Staff who may edit the course (admins, the course's instructors) add PDF / PowerPoint files and
  links, reorder them and delete them from the course's management page.
- Claude Code can list, add and delete course files through the admin API and `tools/hub`.

## Non-goals

- No notes, discussion, done mark, study pack or revision mode for course files. The viewer's
  "add note" button is hidden for them.
- No notification when a course file is added.
- No draft state: a course file is visible to every logged-in user as soon as it is added, as with
  published lectures. Every logged-in user can open every course today.
- Not in search, and not in Home's "continue where you left off".
- No audio or video course files, and no MCP tools for course files (both can come later).
- No renaming: the label is the file name, as for lecture files.

## Anti-goals

- Any change in how lectures behave today (their files, progress, positions, notes, video merge).
- A course file reachable without logging in.

## Approaches

1. **A course file is a `Resource` owned by a course instead of a lecture (chosen).** `lectureId`
   becomes optional and a new optional `courseId` is added. The viewer, page memory
   (`DocumentPosition`), PowerPoint conversion, phone-light PDFs and the authenticated file route all
   keep working unchanged. Every place that assumed `resource.lectureId` is a string is found by the
   type checker.
2. A new `CourseFile` table. This keeps the two cleanly apart, but conversion, PDF optimisation and
   page memory are all keyed on `Resource`, so they would have to be duplicated or generalised.
3. A hidden "reference lecture" flag on `Lecture`. Least new code at first, but it needs exceptions
   in about 17 places (progress, notifications, revision, search, Home, lecture lists, the hub CLI…).
   The file would also still open on a lecture page with a done button and a discussion. Fragile.

## Design

**Data.** `Resource.lectureId` becomes optional. A new `Resource.courseId` (optional, FK to
`Course`, cascade delete, index `(courseId, position)`) and a `Course.files` relation are added.
Exactly one of the two is set; the services that create resources guarantee this. The Prisma
migration leaves existing rows untouched.

**Kinds.** DOCUMENT (PDF, PPT, PPTX; PowerPoint is converted to PDF and PDFs are made light for
phones, exactly as for lectures) and LINK. Other file types are refused (415).

**Access.**
- Viewing: any logged-in user. The file route's `visibleTo` accepts a resource that has a
  `courseId`. `saveDocumentPage` accepts a course file for any logged-in user.
- Managing: `canManage(actor, courseId)`. Students get 403.

**Services** (`src/lib/services/content.ts`, `attach.ts`):
- `nextPosition` works per owner (lecture or course).
- `addLinkResource`, `deleteResource` and `reorderResources` check permission through the
  resource's lecture or course.
- `handleFileUpload` gets a third target, `courseId`. The rule stays "exactly one target".
- `deleteCourse` also deletes the stored files of course files. Today it only collects lecture
  resources.
- Lecture-only paths (video upload, video merge, audio/video progress, Home, notes) keep working
  only on lecture resources. Where the type checker flags a nullable `lectureId`, the code handles it
  explicitly instead of using a `!` assertion.

**Student UI** (`/courses/[id]`). A "Course files" section comes after the lecture list. It shows
each document as a `DocumentCard`, collapsed by default, with the saved page, and each link as on a
lecture page (opens in a new tab). `PdfViewer` gets an option that hides the note button.

```
┌ Course files ─────────────────────────────┐
│ 📄 Bentley - Principles of Measurement …  ▾ │
│ 🔗 NotebookLM — IMS                     ↗ │
└───────────────────────────────────────────┘
```

**Staff UI** (`/manage/courses/[id]`). A "Course files" section with the same list controls as a
lecture (up/down, delete), an `UploadField` posting to `/api/upload?courseId=…`, and an add-link form.

**Admin API and hub CLI.**
- `GET courses/:idOrCode/files` returns `[{ id, kind, label, url, status }]`.
- `POST courses/:idOrCode/files` takes a multipart file, or JSON `{ label, url }` for a link.
- `DELETE courses/:idOrCode/files/:resourceId`.
- `hub files <course>`, `hub file add <course> <file>...`, `hub file link <course> <label> <url>`,
  `hub file delete <course> <resourceId>`. The README's hub section is updated.

**Text.** New keys in both `ar.json` and `en.json` ("ملفات المادة" / "Course files", …).
Logical CSS classes only.

## Tests and checks

- Unit: uploads to a course (accepted and refused kinds; a student or another course's instructor
  gets 403); the file route (a logged-in student can read a course file, no login gives 401); page
  memory on a course file; delete and reorder permissions; course delete removes the stored files;
  the admin API endpoints.
- Browser: a new `tests/e2e/course-files.mjs`. Staff upload a PDF on the manage page, a student sees
  the section, opens the viewer, turns a page, reloads and lands on the same page.
- Before merging: `npm test`, `npx tsc --noEmit`, `npx eslint src tests`, `next build`, then
  `tests/e2e/phase1.mjs`, `phase2.mjs` and `course-files.mjs`, each against a fresh database.

## Delivery

- Work on the `course-files` branch. It is merged into `main` (which deploys the live site) only
  after all checks pass and with the admin's go-ahead.
- After the deploy: `hub file add IMS "<book>.pdf"`, then check that it opens and its page count.
  Next, set "Lecture 0" to draft with `hub lecture set … --draft`, which hides it from students at
  once. The admin then deletes it with the delete button on its management page; the admin API has
  no lecture delete.

## Left to the builder

The exact component split, migration name, test file layout and the exact i18n key names.
