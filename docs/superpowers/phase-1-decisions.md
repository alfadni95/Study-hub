# Phase 1 — decisions and open items

Recorded while building Phase 1 (see `docs/superpowers/plans/2026-11-16-phase-1-core.md`).

## Decisions made by the builder

- Pre-flight: T2 consumes User/Session (T1) ok; T3 consumes requireRole/rateLimit (T2) ok; T5 enqueues convert-pptx defined in T6 — Ruling: T5 calls enqueue() from a stub jobs.ts created in T5 (enqueue only), T6 adds runner — avoids forward dependency — cost: none.
- Task 1: Ruling: Prisma pinned to 7.10.1 (npm "latest" is an 8.0 RC; spec says stable) with better-sqlite3 driver adapter — cost if wrong: minor upgrade later.
- Task 1: Ruling: disabled Next cacheComponents/partialPrefetching defaults — every page is per-user and dynamic — cost: none for this app.
- Task 1: Ruling: enums stored as strings (SQLite has no enums), validated by zod — cost: none.
- Task 1: Ruling: hashPassword lives in src/lib/password.ts and seedAdmin in src/lib/seed.ts (auth.ts re-exports) so seeding does not import next/headers — cost: none.
- Task 1: Ruling: env is lazily parsed; added Lecture.publishedAt for "New this week" (Task 8) — cost: none.
- Task 2: Ruling: Next 16 renamed middleware to proxy; src/proxy.ts only gates pages by cookie presence and excludes /api (proxy buffers request bodies, which would break large uploads); API routes authenticate themselves — cost: none, real checks are server-side.
- Task 3+: Ruling: business logic lives in src/lib/services/*.ts taking an explicit `actor`; server actions are thin wrappers (requireUser + service + revalidate). Plan's action-level tests are written against services — cost: wrappers untested by unit tests, covered by the Task 9 end-to-end run.
- Task 3: Ruling: locale is read from cookie sh_locale (kept in sync with User.locale on login/switch) — avoids a DB read per request — cost: none.
- Task 3: Ruling: ActionForm submits by hand (preventDefault + startTransition) so fields keep values after a server error; forms need JS — cost: no progressive enhancement.
- Task 3: Ruling: src/lib/dates.ts and tests/dates.test.ts (Task 7 Step 1 for dates) were pulled forward because the invites page shows expiry dates; watched RED (module missing) then GREEN.
- Task 3: Ruling: countdown() uses Intl.RelativeTimeFormat ("in 2 days"/"خلال يومين", "3 hours ago") instead of custom strings — cost: wording differs slightly from spec sketch.
- Task 4: Ruling: resources are reordered with up/down buttons, not drag (SPEC §7.9 says drag) — reliable on touch screens, no extra dependency — cost: user may want real drag later.
- Task 4: Ruling: admin pages use requirePageRole (404 for non-admins) instead of throwing ForbiddenError, since layout and page render concurrently.
- Task 5: Ruling: added `busboy` to stream multipart uploads to disk (request.formData() would hold a 500 MB file in memory) — cost: one small dependency.
- Task 5: Ruling: oversized upload is drained then refused with 413 (plus an early Content-Length refusal) because aborting mid-stream hung the multipart parser — cost: a lying client can make the server read (not store) extra bytes.
- Task 5: Ruling: StoredFile.size is Int (max ~2 GB); Phase 2 video (4 GB) needs a migration to BigInt — cost: one migration in Phase 2.
- Task 5: Ruling: upload size test lives in tests/upload-limit.test.ts and sets MAX_UPLOAD_MB=0.1 before env is read, instead of a test-only hook in production code.
- Task 5: Ruling: files of deleted resources/lectures/courses are removed from disk (not in plan; otherwise disk fills) — covered by tests.
- Task 6: Ruling: sticky audio sits under the header (sticky top) rather than at the bottom, so it stays visible while turning slides and does not collide with the bottom tab bar.
- Task 6: Ruling: playback speed is remembered in localStorage for now; per-student cross-device speed is Phase 2 (video player) — cost: speed not synced across devices in Phase 1.
- Task 6: Ruling: PDF text layer is off (faster on phones) — cost: no text selection in slides.
- Task 6: Ruling: pdf.js worker/cmaps/fonts are copied to public/pdfjs by postinstall (self-hosted, no CDN).
- Task 8: Ruling: Home data lives in services/home.ts with its own tests (not in plan) — deadlines hide done items and overdue items older than 14 days — cost: an old overdue item is only on the Assignments page.
- Task 8: Ruling: tests/e2e/phase1.mjs (Task 9 Step 2) written now and run against the dev server on a fresh DB: passed. It assumes a freshly seeded database; rerunning on used data fails its count assertions by design.
- Task 9: Ruling: no Next "standalone" output; the image runs `next start` with production node_modules so the Prisma CLI is available for `migrate deploy` at start — cost: larger image (~1 GB of node_modules + LibreOffice).
- Task 9: Ruling: entrypoint starts as root only to chown /data, then drops to user `node` with setpriv.
- Task 9: Ruling: removed direct better-sqlite3 dependency (the Prisma adapter brings its own); builder stage installs python3/make/g++ in case it must compile.
- Final: Ruling: invite acceptance limit raised from 10 to 100 per hour per address — a whole class joining from one campus network would hit 10; tokens are unguessable — cost: none meaningful.
- Final: Ruling: README backup steps now say to stop the app before copying the database (reviewer minor #9, regraded: a damaged backup is real harm).
- Final: Ruling: instructors may edit the code/title/description of a course they teach (reviewer minor #4; SPEC §4 lists "Courses" as admin-only for create/delete) — cost: user may want this admin-only.

## Not verified

- Task 9: NOT VERIFIED HERE: the real `docker build` (apt layers: LibreOffice, ffmpeg, fonts, build tools) — this sandbox blocks deb.debian.org (403). Verified instead: a sandbox variant of the image without the apt layers (health ok, runs as uid 1000, migrations applied, login, data persists across container restart) and the full e2e against `next build && next start` on the host with real soffice.

## Review findings fixed

- fixed upload target confusion (lectureId + assignmentId let an instructor attach to another course's assignment) — tests/review-fixes "upload target" RED→GREEN, suite 163/163
- fixed 5-minute request limit killing large uploads (scripts/long-uploads.cjs preload, tmp cleaned at start) — "long uploads" + "startup housekeeping" RED→GREEN, suite 163/163; production e2e passes with the preload
- fixed login rate limit bypass via forged X-Forwarded-For (use last entry; plus 20/hour per email) — "client address" + "login attempts" RED→GREEN, suite 163/163

## Deferred minor findings

- going back to the page a document was opened at is not saved (PdfViewer), so "Continue" can point to a later page.
- any ZIP passes as .pptx and any OLE file as .ppt (staff-only upload; conversion then fails cleanly).
- a PDF converted for a resource deleted mid-conversion stays on disk.
- SESSION_SECRET is required but not used yet (reserved for signed URLs in Phase 3).
- login response time differs for unknown emails.
- a malformed session cookie on /api routes gives 500 instead of 401.
- expired sessions and finished jobs are never pruned.
- a job whose final status write fails stays RUNNING until restart.
