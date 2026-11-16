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
