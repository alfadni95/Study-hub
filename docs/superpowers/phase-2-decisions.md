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
