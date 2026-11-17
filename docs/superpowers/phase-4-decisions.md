# Phase 4 — decisions made during the build

Every ruling taken while executing `docs/superpowers/plans/2026-11-17-phase-4-community.md`, in order, with what it costs if wrong; then the final review outcome.

## Rulings

- Worktree: Ruling: work on branch phase-4-community in the main checkout, no separate worktree — single session, branch already isolated from main — cost: none.
- Task 1: Ruling: added WebP to accepted file types in files.ts (TYPES) — plan says JPEG/PNG/WebP and WebP was missing — cost if wrong: WebP also accepted for lecture images (harmless).
- Task 1: Ruling: PostView exposes `author` (row's `user` mapped) per plan interface; implementation first returned `user`, fixed.
- Task 1: Ruling: deleteLecture/deleteCourse also delete post image files — plan missed it; cascade would orphan files — test "post images are removed with their lecture and with their course".
- Task 1: Ruling: after `prisma migrate dev`, run `npx prisma generate` (client was stale) — note for later migrations.
- Task 2: Ruling: serverActions.bodySizeLimit raised to 6mb (next.config.ts) so a 5 MB image fits a server action — default is 1 MB — cost if wrong: larger bodies accepted by all actions (all still authenticated).
- Task 2: Ruling: added service `shareNote(actor, noteId)` (plan only named the action) with test; Discussion listens to a `sh:posts-changed` window event so a shared note appears without reload.
- Task 2: Ruling: tests/e2e/phase4.mjs started in Task 2 (discussion part) instead of Task 7 — UI needed a real check now; Task 7 extends it.
- Task 2: Ruling: page load of the lecture marks the discussion seen (it is on the same page) — cost if wrong: badge clears even if the user never scrolled to the discussion.
- Task 3: Ruling: myCourseIds lives in src/lib/services/myCourses.ts, not home.ts — home.ts in the chain content→notifications→home→assignments→content left `httpUrl` undefined (500 in admin-api test); RED: existing test "create and update an assignment" → GREEN.
- Task 3: Ruling: notifications page marks read from a client component then router.refresh() — the bell is in the layout, which does not re-render on navigation (Next docs) — cost: the "new" highlight disappears right after opening; bell also only updates on full loads/refresh (no polling).
- Task 3: Ruling: ensureDeadlineNotifications runs in the (app) layout — runs on full page loads and refreshes, not on every client navigation — cost if wrong: a deadline entering the 24 h window shows on the next full load.
- Task 3: Ruling: notification texts take one isolated value ({what}) with U+2068/U+2069 so "SIG · HW1" keeps its order in Arabic.
- Task 4: Ruling: index writes create the FTS table themselves (ensureTable); ensureSearchIndex (table + rebuild when empty) runs at start — services run in tests/other code paths before startup — cost: none.
- Task 4: Ruling: snippets are the start of the original text (≤160 chars), not FTS snippet() — FTS stores normalised text (no tashkeel, lower-case) which would look wrong — cost: the matched word may be outside the shown part of a long post.
- Task 4: Ruling: normalizeArabic also maps ؤ→و and ئ→ي (beyond the plan's list) — common spelling variants — cost: none known.
- Task 4: Ruling: test "odd characters" case `${word} AND` replaced by `(${word}*` and `-${word}` — AND is treated as a word by design, so requiring it to match was a test error.
- Task 5: Ruling: lecture choice uses a GET form (?l=id&l=id) instead of `?l=id1,id2` — both are read; a plain form needs no script — cost: none.
- Task 5: Ruling: "retry the wrong ones" in revision retries wrong quiz questions only; cards answered "again" already come back within the session.
- Task 6: Ruling: setTheme lives in services/users.ts next to setLocale (plan said study.ts) and the action `switchTheme` in actions/auth.ts next to switchLocale — same pattern as the language — cost: none.
- Task 6: Ruling: service worker caches only /offline.html and the 192 icon; e2e asserts the cache holds nothing else.
- Task 7: Ruling: phase2.mjs failed (resume missing on 2nd load). Root cause: MediaPlayer resumed only in React onLoadedMetadata; metadata loaded before hydration (readyState 4, currentTime 0) so the event was missed — latent since Phase 2, exposed by heavier Phase 4 pages. Fix: native listener in an effect + handle readyState>=HAVE_METADATA at once. RED: repro script 1/4 resumed → GREEN 4/4.
- Final: fixed image over the action body limit breaking the page — client size check + rejection caught in useAction; e2e step added AFTER the fix (not seen RED) — Ruling: accepted, old build not re-run to save a build cycle — cost: the step proves the message, not the old crash.
- Final: Ruling: seen-time taken before reading, and polling only while the page is visible — not unit-testable (needs interleaving) — verified by reading — cost if wrong: an occasional post not counted as unread.
- Final: Ruling: service worker keeps no fetch handler and the offline page is removed — with a fetch handler the keepalive position save on leaving a page was lost (phase2 e2e failed 3/3 with SW, passed 2/2 with SW blocked) — cost: offline visitors see the browser's own error page; deviates from the approved design.

## Final review (code-review, high, main...HEAD)

- Final: fixed EXIF orientation dropped (portrait photos sideways) — "the orientation is kept…" RED→GREEN (BE + LE TIFF).
- Final: fixed stripJpegMetadata failing open on unreadable layout — "a JPEG whose segments cannot be read is refused…" RED→GREEN.
- Final: fixed deactivated author still got REPLY notifications — "a deactivated author gets no reply notification" RED→GREEN.
- Final: fixed search visibility ignoring role (demoted ex-instructor saw drafts) — uses canManageCourse — test RED→GREEN.
- Final: fixed notifications listing hidden lectures/assignments (titles leaked) — stillVisible() filter in list and count — test RED→GREEN.
- Final: minor (deferred): unreadCounts runs one COUNT per lecture (N+1) — fine for ~30 lectures.
- Final: minor (deferred): search() runs ensureSearchIndex (COUNT over FTS) on every query.
- Final: minor (deferred): notifications created one INSERT at a time without a transaction; all insert errors (not only duplicates) are ignored.
