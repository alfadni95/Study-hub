# Phase 2 — decisions and open items

- Own tus-style chunk protocol instead of a tus library (see plan) — cost if wrong: swap in a library later; the client and three handlers are isolated.
- Videos cannot go through the ordinary upload form; only the resumable uploader accepts them — one path to test.
- Only the person who started a resumable upload can continue it (it is tied to their account).
- A chunk cut off mid-way is kept; the client asks for the offset and continues from the bytes that arrived.
- Start-up cleaning keeps partial files of resumable uploads so an upload survives a redeploy.
- ffmpeg settings: libx264 `veryfast`, CRF 27, AAC 96k stereo, height capped at 720, `+faststart`, run under `nice -n 15`, 8-hour cap.
- If compression fails but the upload is browser-playable, students keep the original (status READY with a stored error) instead of seeing a failure.
- After compression `fileId` points at the compressed file unless `KEEP_ORIGINAL_VIDEO=true`.
