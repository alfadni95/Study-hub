# Phase 4 — Community and polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Discussion under every lecture (with note sharing), in-site notifications, FTS5 search, revision mode, PWA install, and a chosen light/dark theme.

**Architecture:** Same pattern as Phases 1–3: rules in `src/lib/services/*` taking an explicit `actor`, thin server actions in `src/lib/actions/*`, server components for pages, small client components for interaction. No new services; freshness by polling.

**Tech Stack:** Next.js (App Router, see `AGENTS.md`), Prisma + SQLite (FTS5 via raw SQL), next-intl, Tailwind, KaTeX, vitest, Playwright for e2e.

**Spec:** `docs/superpowers/specs/2026-11-17-phase-4-community-design.md` (and `SPEC.md` §5.4, §7, §9).

## Global Constraints

- Every user-facing text in both `src/i18n/ar.json` and `src/i18n/en.json` (`tests/i18n.test.ts` checks keys match).
- Logical CSS classes only (`ms-`, `pe-`, `start-`…); Arabic RTL and English LTR both work.
- Dates only through `src/lib/dates.ts` (Asia/Riyadh, Latin digits).
- No new runtime dependencies. No sockets, no push, no email, no scheduler beyond the existing housekeeping.
- User-written text is never inserted as HTML; only KaTeX output is.
- Post text ≤ 5000 characters; one image per post, JPEG/PNG/WebP, ≤ 5 MB; 20 posts per 10 minutes per user.
- Notifications kept 60 days. Discussion poll every 60 s plus on window focus.
- Verification before claiming done: `npm test`, `npx tsc --noEmit`, `npx eslint src tests`, and for UI tasks `node tests/e2e/phase1.mjs`, `phase2.mjs`, `phase3.mjs`, `phase4.mjs`, each on a fresh database after `next build`.

## Review Focus

1. A reply to a reply (two levels) must be refused, not silently attached → Task 1 test `replies only go under a top-level post`.
2. FTS5 syntax in a search box (`"`, `*`, `-`, `NEAR`, `(`, `AND`) must not crash and must still find plain words → Task 4 test `odd characters in the query are treated as words`.
3. A lecture published, hidden, then published again must notify once; authors are not notified of their own reply; deactivated users get nothing → Task 3 tests.
4. A post image on a hidden lecture must not be served to students, and a deleted post's image files must be removed → Task 1 tests `post images follow lecture visibility` and `deleting a post removes its replies and image files`.
5. A JPEG with GPS EXIF must come out without the APP1 segment but still decode; a file renamed to `.jpg` that is not an image is refused → Task 1 tests `stripJpegMetadata` and `non-image refused`.

---

### Task 1: Discussion data and rules

**Files:**
- Modify: `prisma/schema.prisma` (+ migration `npx prisma migrate dev --name discussion`)
- Create: `src/lib/services/discussion.ts`
- Modify: `src/lib/files.ts` (add `stripJpegMetadata`)
- Modify: `src/app/api/files/[id]/route.ts` (`visibleTo` also checks `Post.imageFileId`)
- Test: `tests/discussion.test.ts`

**Interfaces:**
- Produces (schema): `Post { id, lectureId, userId, parentId?, text, imageFileId?, isQuestion Boolean @default(false), acceptedReplyId?, pinned Boolean @default(false), resourceId?, timeSec Float?, page Int?, createdAt, editedAt? }` (cascade on lecture/user/parent delete; `@@index([lectureId, createdAt])`) and `DiscussionSeen { userId, lectureId, seenAt; @@id([userId, lectureId]) }`.
- Produces (service, all take `actor: Actor` = `Pick<User,"id"|"role">` first):
  - `listPosts(actor, lectureId): Promise<PostView[]>` — top-level posts pinned first then newest, each with `replies` oldest first; `PostView` adds `author: { id, name }`, `canEdit`, `canModerate`, `canAccept`, `imageFileId`.
  - `createPost(actor, { lectureId, parentId?, text, isQuestion?, image?: { buffer: Buffer; name: string }, anchor?: { resourceId: string; timeSec?: number; page?: number } }): Promise<Post>`
  - `updatePost(actor, id, text): Promise<Post>`; `deletePost(actor, id): Promise<void>`
  - `setPinned(actor, id, pinned: boolean)`; `acceptReply(actor, replyId)` (toggles; clears when the same reply is accepted again)
  - `markDiscussionSeen(actor, lectureId)`; `unreadCounts(actor, lectureIds: string[]): Promise<Record<string, number>>`
  - `class RateLimitedError extends Error` (thrown after 20 posts in 10 min; reuse `rateLimit` from `src/lib/auth.ts`)
- Produces (files): `stripJpegMetadata(buffer: Buffer): Buffer` — drops APP1 (EXIF/XMP, where GPS lives) and COM segments and keeps every other segment; non-JPEG input is returned unchanged.
- Consumes: `getLecture(lectureId, user)` and `canManage(actor, courseId)` from `content.ts`; `storeUpload` / `sniffKind` / `deleteStoredFiles` from `files.ts`.

- [ ] **Step 1: Write the failing tests** in `tests/discussion.test.ts` (setup: admin, instructor of the course, outsider instructor, two students, a published lecture):
  - `everyone who can see the lecture can post; replies only go under a top-level post` — reply to a reply rejects (ZodError or ValidationError); post on a hidden lecture by a student rejects with `NotFoundError`.
  - `authors edit and delete their own posts; others cannot` — student B editing A's post → `ForbiddenError`; `editedAt` set after edit.
  - `staff of the course pin and delete; an instructor of another course cannot` — outsider → `ForbiddenError`.
  - `the question's author or staff accept one reply; accepting again clears it` — other student → `ForbiddenError`; accepting on a non-question → rejects.
  - `list order: pinned first, then newest; replies oldest first`.
  - `deleting a post removes its replies and image files` — files gone from disk and `StoredFile`.
  - `post images follow lecture visibility` — call `GET` of `/api/files/[id]` with a student cookie: 200 while published, 404 after `published=false`, 200 for admin.
  - `non-image refused` — PDF bytes named `a.jpg` → `FileRejectedError`; 6 MB image → `FileTooLargeError`.
  - `stripJpegMetadata` — a JPEG built in the test with an APP1 `Exif\0\0` segment: output has no `0xFFE1` marker, still starts `FFD8` and ends `FFD9`, APP0 kept; PNG input unchanged.
  - `rate limit: the 21st post within 10 minutes is refused` → `RateLimitedError`.
  - `unread counts posts by others since the user last opened the discussion` — own posts never count; `markDiscussionSeen` resets to 0.
  - `text over 5000 characters or empty is refused`.
- [ ] **Step 2: Run** `npx vitest run tests/discussion.test.ts` — expect FAIL (module not found).
- [ ] **Step 3: Add the schema + migration, `stripJpegMetadata`, the service, and the `visibleTo` branch** (a post image is visible when its post's lecture is published or the user can manage the course).
- [ ] **Step 4: Run** `npx vitest run tests/discussion.test.ts` — expect PASS; then `npm test`, `npx tsc --noEmit`, `npx eslint src tests`.
- [ ] **Step 5: Commit** `Add discussion data and rules: posts, one level of replies, answers, pins, images without EXIF, unread counts`.

### Task 2: Discussion on the lecture page, note sharing, unread badge

**Files:**
- Create: `src/lib/actions/discussion.ts`, `src/components/discussion/Discussion.tsx` (client: list, composer, polling), `src/components/discussion/PostText.tsx`, `src/lib/postFormat.ts`
- Modify: `src/app/(app)/lectures/[id]/page.tsx` (section `#discussion` last, calls `markDiscussionSeen`), `src/components/NotesPanel.tsx` (Share button), `src/app/(app)/courses/[id]/page.tsx` (unread badge), `src/components/pack/QuizPlayer.tsx` and `FlashcardPlayer.tsx` (`dir="auto"` on options/sides), i18n files
- Test: `tests/post-format.test.ts`

**Interfaces:**
- Consumes: Task 1 service functions; `jumpTo(anchor)` from `src/components/studyBus.ts`; `MathText` from `src/components/Math.tsx`.
- Produces: `parsePostText(text: string): Token[]` in `src/lib/postFormat.ts`, where `Token = { kind: "text" | "bold" | "italic" | "code" | "math"; value: string } | { kind: "time"; value: string; seconds: number } | { kind: "page"; value: string; page: number } | { kind: "break" }`.
- Actions (all through `run()` from `actions/helpers.ts`; new error keys `rateLimited`, `tooLong`): `createPostAction(formData)`, `updatePostAction(id, text)`, `deletePostAction(id)`, `pinPostAction(id, pinned)`, `acceptReplyAction(replyId)`, `shareNoteAction(noteId)` (creates a post from the note's text and anchor), `listPostsAction(lectureId)` for polling.

- [ ] **Step 1: Write the failing tests** in `tests/post-format.test.ts`:
  - `12:34` → time 754; `1:02:03` → time 3723; `12:75` and `2026-11-17` and `3:1` are plain text.
  - `p.14`, `p. 14`, `ص14`, `ص 14` → page 14.
  - `**bold**`, `*it*`, `` `x` ``, `$a^2$` → their kinds; unclosed `**` stays text; `<script>` stays text.
  - newline → `break`.
- [ ] **Step 2: Run** `npx vitest run tests/post-format.test.ts` — expect FAIL.
- [ ] **Step 3: Implement `parsePostText`, `PostText` (renders tokens with React; time → `jumpTo` the lecture's first VIDEO resource else AUDIO; page → first DOCUMENT; anchor from a shared note jumps to its own resource), actions, `Discussion` (question toggle, image picker with preview, reply box under each post, edit/delete/pin/accept controls by the `can*` flags, `router.refresh()`-free polling via `listPostsAction` every 60 s and on `focus`), the Share button, the badge (`unreadCounts` on the course page, badge on lecture rows), and `dir="auto"`.**
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npx eslint src tests` — expect PASS.
- [ ] **Step 5: Commit** `Add lecture discussion UI, note sharing and unread badges`.

### Task 3: Notifications

**Files:**
- Modify: `prisma/schema.prisma` (+ migration `notifications`), `src/lib/services/content.ts` (`saveLecture` hook), `src/lib/services/discussion.ts` (reply hook), `src/lib/housekeeping.ts` (delete > 60 days), `src/components/AppShell.tsx` (bell), i18n
- Create: `src/lib/services/notifications.ts`, `src/app/(app)/notifications/page.tsx`
- Test: `tests/notifications.test.ts`

**Interfaces:**
- Produces (schema): `Notification { id, userId, kind String /* NEW_LECTURE | REPLY | DEADLINE */, lectureId?, postId?, assignmentId?, key String @unique /* `${kind}:${userId}:${targetId}` */, createdAt, readAt? }`.
- Produces (service): `notifyNewLecture(lectureId)`, `notifyReply(replyId)`, `ensureDeadlineNotifications(user, now: Date)`, `listNotifications(user)`, `unreadNotificationCount(user)`, `markAllRead(user)`, `deleteOldNotifications(now: Date)`.
- Consumes: the "my courses" rule from `homeData` (no selection = all courses) — extract it as `myCourseIds(user): Promise<string[] | null>` in `src/lib/services/home.ts` (null = all) and reuse it in both places.

- [ ] **Step 1: Write the failing tests:**
  - `publishing a lecture notifies users who follow its course; published, hidden and published again notifies once` (key uniqueness; use `createMany`/`upsert` that ignores duplicates).
  - `users with no course selection get every course; a user who chose another course does not; deactivated users get nothing; the publisher is not notified`.
  - `a reply notifies the post's author, not the replier replying to their own post`.
  - `deadline notifications: published, not done, in my courses, due within 24 h in Riyadh; created once however many times pages load` (use `now` param: due 23 h ahead → yes; 25 h → no; done → no; overdue → no).
  - `unread count and mark all read`; `notifications older than 60 days are deleted`.
- [ ] **Step 2: Run** `npx vitest run tests/notifications.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** (hook `notifyNewLecture` in `saveLecture` only when `publishedAt` goes from null to a date; `ensureDeadlineNotifications` called from `src/app/(app)/layout.tsx` before rendering; bell = icon + count badge linking to `/notifications`; the page lists newest first with a link to the lecture/post/assignment and calls `markAllRead` after loading).
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npx eslint src tests` — expect PASS.
- [ ] **Step 5: Commit** `Add in-site notifications: new lecture, reply, deadline within 24 h`.

### Task 4: Search

**Files:**
- Create: `src/lib/search.ts`, `src/app/(app)/search/page.tsx`
- Modify: services that change indexed content (`content.ts` saveLecture/deleteLecture, `packs.ts` putPack, `notes.ts` add/update/delete, `discussion.ts` create/update/delete), `src/instrumentation.ts` (`ensureSearchIndex()` at start), `AppShell.tsx` (search icon), i18n
- Test: `tests/search.test.ts`

**Interfaces:**
- Produces: `normalizeArabic(text: string): string`; `ensureSearchIndex(): Promise<void>` (creates `search_index` FTS5 virtual table `(kind UNINDEXED, refId UNINDEXED, lectureId UNINDEXED, userId UNINDEXED, body)` with `tokenize='unicode61 remove_diacritics 2'` via `$executeRawUnsafe`, and rebuilds when empty); `indexLecture(lectureId)`, `indexNote(noteId)`, `indexPost(postId)`, `removeFromIndex(kind, refId)`; `search(user, query: string): Promise<{ lectures: Hit[]; notes: Hit[]; posts: Hit[] }>` with `Hit = { refId, lectureId, title, snippet }`.
- The virtual table is created at runtime, **not** in a Prisma migration (Prisma would report FTS shadow tables as drift).

- [ ] **Step 1: Write the failing tests:**
  - `normalizeArabic` — `"أَحْمَد"`→`"احمد"`, `"مدرسة"`→`"مدرسه"`, `"على"`→`"علي"`, `"إآ"`→`"اا"`, tatweel removed, Latin lower-cased.
  - `finds a lecture by title, objective and summary; a partial word matches` (`"تحوي"` finds `"تحويل"`).
  - `Arabic without hamza or tashkeel finds the written form`.
  - `notes are found only by their owner`.
  - `posts and lectures on hidden lectures are not returned to students, but are to staff of the course`.
  - `edited and deleted content updates the index`.
  - `odd characters in the query are treated as words` — queries `'"'`, `'*'`, `'a - b'`, `'NEAR(x)'`, `'(DSP'`, `'AND'`, `''` do not throw; `'"sampling"'` still finds a lecture with "sampling".
- [ ] **Step 2: Run** `npx vitest run tests/search.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** (query: normalise, split into word tokens, quote each and append `*`, join with spaces; up to 20 hits per group; snippet via FTS5 `snippet()`; visibility checked against `getLecture`-equivalent rules in one query).
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npx eslint src tests` — expect PASS.
- [ ] **Step 5: Commit** `Add search across lectures, my notes and discussion (FTS5, Arabic normalisation)`.

### Task 5: Revision mode

**Files:**
- Create: `src/app/(app)/courses/[id]/revision/page.tsx`, `src/components/pack/RevisionPlayer.tsx`
- Modify: `src/lib/services/packs.ts` (add `revisionItems`), `src/app/(app)/courses/[id]/page.tsx` (button), i18n
- Test: add to `tests/pack-services.test.ts`

**Interfaces:**
- Produces: `revisionItems(user, courseId, lectureIds: string[]): Promise<RevisionItem[]>` with `RevisionItem = { kind: "quiz"; lectureId; lectureLabel; item: QuizItem } | { kind: "card"; lectureId; lectureLabel; card: Flashcard }` — all quiz items of the chosen visible lectures + their due cards (`flashcardQueue(...).due`), shuffled server-side.
- Consumes: `getPack`, `flashcardQueue`; client calls existing `reviewCard` action for cards. Quiz answers are checked client-side from `item.answer` and **not** saved.

- [ ] **Step 1: Write the failing tests:** `revision mixes all quiz questions and only the due cards of the chosen lectures`; `lectures of another course, hidden lectures and lectures without a pack are ignored`.
- [ ] **Step 2: Run** `npx vitest run tests/pack-services.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** the service, the page (lecture checkboxes, all with a pack ticked; "Start" → same page with `?l=id1,id2`), and `RevisionPlayer` (one item at a time; end screen with score per lecture and "retry the wrong ones"; leave any time).
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npx eslint src tests` — expect PASS.
- [ ] **Step 5: Commit** `Add revision mode: mixed quiz questions and due flashcards per course`.

### Task 6: Theme and PWA

**Files:**
- Modify: `prisma/schema.prisma` (`User.theme String @default("system")`, migration `theme`), `src/app/layout.tsx` (`data-theme` from cookie `sh_theme`, manifest link, theme-color), `src/app/globals.css` (tokens under `[data-theme=dark]` and `[data-theme=system]` inside the media query), `src/app/(app)/settings/page.tsx` + `src/lib/actions/study.ts` or `auth.ts` (save theme, set cookie), `src/proxy.ts` matcher (exclude `sw.js`, `offline.html`), i18n
- Create: `public/manifest.webmanifest`, `public/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (drawn once from an SVG with Playwright and committed), `public/sw.js`, `public/offline.html`, `src/components/RegisterSW.tsx`
- Test: `tests/theme.test.ts` (service-level: saving `"dark"` stores it; `"blue"` refused)

**Interfaces:**
- Produces: `setTheme(user, theme: "system" | "light" | "dark")` in `src/lib/services/study.ts`; cookie `THEME_COOKIE = "sh_theme"` exported next to `LOCALE_COOKIE` in `src/i18n/request.ts`.
- `sw.js`: `install` caches only `/offline.html`; `fetch` for navigations falls back to it on network error; nothing else cached.

- [ ] **Step 1: Write the failing test** `tests/theme.test.ts`.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement**; the login page and invite page also get the theme (root layout).
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npx eslint src tests` — expect PASS; check `curl -s localhost:3000/manifest.webmanifest` returns JSON without a login.
- [ ] **Step 5: Commit** `Add theme setting (system/light/dark) and PWA install (manifest, icons, offline page)`.

### Task 7: Phase 4 end-to-end check and docs

**Files:**
- Create: `tests/e2e/phase4.mjs`
- Modify: `README.md` (phase table, "Using the site" bullets for discussion, notifications, search, revision, install, theme; commands table), `PROGRESS.md`

- [ ] **Step 1: Write `tests/e2e/phase4.mjs`** (same style as `phase3.mjs`, phone viewport, fresh DB): admin creates course + lecture with slides and a short video (ffmpeg) via the UI or `tools/hub`; student A posts a question with `$x^2$`, `0:05` and a photo (JPEG with EXIF from a fixture built in the script) → maths rendered, `0:05` jumps the video, downloaded image has no `Exif`; student B replies; A sees 1 unread in the bell, marks B's reply as the answer; unread badge on the course page for B before opening; instructor of another course has no pin button; search finds the post and a summary word typed without hamza; a note shared to the discussion shows its timestamp; revision session over two lectures shows both questions and cards; settings → dark sets `html[data-theme=dark]`; `/manifest.webmanifest` served; no JS errors.
- [ ] **Step 2: Run** all four e2e scripts on fresh databases after `next build` — expect all to pass.
- [ ] **Step 3: Update README and PROGRESS; commit** `Add Phase 4 end-to-end check and docs`.
