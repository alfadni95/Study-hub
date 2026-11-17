# Phase 2 — decisions and open items

- Own tus-style chunk protocol instead of a tus library (see plan) — cost if wrong: swap in a library later; the client and three handlers are isolated.
- Videos cannot go through the ordinary upload form; only the resumable uploader accepts them — one path to test.
- Only the person who started a resumable upload can continue it (it is tied to their account).
- A chunk cut off mid-way is kept; the client asks for the offset and continues from the bytes that arrived.
- Start-up cleaning keeps partial files of resumable uploads so an upload survives a redeploy.
- ffmpeg settings: libx264 `veryfast`, CRF 27, AAC 96k stereo, height capped at 720, `+faststart`, run under `nice -n 15`, 8-hour cap.
- If compression fails but the upload is browser-playable, students keep the original (status READY with a stored error) instead of seeing a failure.
- After compression `fileId` points at the compressed file unless `KEEP_ORIGINAL_VIDEO=true`.
- The video player uses the browser's own controls (play, seek, full screen work on every phone) plus our bar: −10, +10, speed, full screen, add note.
- Playback speed is stored on the user account (`User.playbackSpeed`), shared by video and audio.
- A player only saves a position after the student has played or moved it (found by the end-to-end test: an untouched second video was saving 0:00 and hiding the real position).
- Position is saved every 10 s while playing, on pause, when the tab is hidden and when the page closes; resume is skipped within 5 s of the start or the end.
- Notes are private even from admins; they sort by recording time, then page, then creation.
- With a video in the lecture the audio player is not sticky (the video card is the main player).
- Request bodies are read with a reader loop (`bodyChunks`) instead of Node stream adapters, so a connection cut in the middle of a chunk ends the chunk early and the bytes that arrived are kept.
- **Known log noise, not fixed:** when a client connection is cut mid-request the server sometimes logs `uncaughtException: Invalid state: Controller is already closed`. It comes from inside Next.js' own request-body handling (seen 1 time in 3 cuts before the reader loop, 0 in 9 and then 1 in 5 after it). The server keeps running and the upload continues correctly (see the 2 GB check below); only the log line is wrong.
- Hourly housekeeping also removes expired sessions and finished jobs older than 30 days (a deferred item from Phase 1).
- Backups: `VACUUM INTO` once per Riyadh day from 03:00 (checked hourly), named `db-YYYY-MM-DD-HHMM.sqlite`, 7 kept; "Back up now" in Admin.
- Storage warning uses the exact ratio (> 80 %), free space from `statfs` on the data directory.

## Verified by hand (not part of the automated tests)

- A real 2.08 GB video (2,237,500,463 bytes, above 2^31) uploaded against the production build with 5 connections cut mid-chunk and one full server restart half-way: the stored file matched the original byte for byte (sha256), compression finished in ~44 s on 4 cores, the student got 1280×720 and the 2 GB original was removed.

## Review (fresh reviewer): no Critical; 4 Important, fixed

- Full disk during a chunk hung the request and blocked the upload → chunks are now written with awaited positional writes; a full disk gives 507 and the offset is restored; an upload is refused up front unless free space is at least twice its size (test: "a full disk fails the chunk with 507…", "refused up front…").
- A connection that goes silent without closing blocked the upload → the server gives up on a chunk after 60 s without data and keeps what arrived; the client times a chunk out after 120 s (test: "a connection that goes silent…").
- A lost answer to the last chunk made the uploader report failure → the upload record stays for an hour marked finished, and the status says `done` (test: "if the answer to the last chunk is lost…").
- Restarts: the compression job is safe to run again (skips when already READY, replaces the poster instead of piling up); chunks are written at their own position (tests: "compression job after a restart").
- Also fixed: a position changed while paused was lost when leaving through an in-site link (end-to-end step added); `KEEP_ORIGINAL_VIDEO=1` was ignored; orphaned partial files are removed hourly; generated files are moved instead of copied; a missing `Upload-Offset` header is a 400; cancelling an upload no longer forgets other uploads of the same lecture.

## Deferred (reviewer's minor findings, not fixed)

- If two containers overlap during a redeploy, a job the old one is still running can be re-queued by the new one. Advice in the README: do not redeploy while a video is compressing.
- When compression of a browser-playable upload finishes, students watching the original are interrupted (the original is deleted at once), and the lecture page refreshes every 5 s during compression.
- "Back up now" copies count toward the 7 kept, so many manual backups push out nightly ones.
- The backup time stamp adds 3 hours by hand instead of using `src/lib/dates.ts`.
- Restore instructions should mention deleting a leftover `db.sqlite-journal`.
- Portrait (phone) recordings are capped by height, so they come out 405×720.
- The admin cannot cancel another person's upload from the storage panel.
- One job at a time: a PowerPoint conversion waits behind a long video compression (the spec asks for one heavy job at a time).
- From Phase 1, still open: weak PowerPoint content check; login timing difference for unknown emails; malformed session cookie gives 500 on API routes; `SESSION_SECRET` unused until Phase 3.
