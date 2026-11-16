# Study Hub Phase 2 (Video and personal study) — Plan

**Goal:** Videos hosted on the platform with resumable upload and background compression; a player that
resumes where each student left off; timestamped notes with export; storage panel and nightly backups.

**Spec:** `SPEC.md` §5.1 (VIDEO), §5.3, §10, §11 Phase 2. Decisions are logged in
`docs/superpowers/phase-2-decisions.md` as they are made.

**Done when (SPEC §11):** a 2 GB upload survives a dropped connection, the video plays compressed, a
student who leaves at 23:41 returns to 23:41, and tapping a note jumps to its moment.

## Approach (builder's calls, SPEC §13)

- **Resumable upload:** our own small tus-style protocol instead of a library — create an upload,
  ask for its offset, send 8 MB chunks with `Upload-Offset`. Three route handlers, fully testable,
  no dependency, and each request is short (no proxy or 5-minute limits). Alternatives considered:
  `@tus/server` + `tus-js-client` (two dependencies, needs adapting to Next route handlers);
  one long streamed request (cannot resume).
- **Compression:** the existing one-at-a-time job runner runs `ffmpeg` under `nice`:
  H.264 + AAC, at most 720p, CRF 27, `+faststart`, plus a poster image. Progress is read from
  `ffmpeg -progress` and stored on the resource. A web-playable original (MP4, H.264/AAC) can be
  watched while the compressed version is prepared. The original is deleted afterwards unless
  `KEEP_ORIGINAL_VIDEO=true`.
- **Player:** one `MediaPlayer` component for video and audio — speed button (0.75–2×, saved on the
  user so it follows them across devices), ±10 s, full screen, position saved every 10 s and on
  pause/leave, "Continue from 23:41" hint.
- **Notes:** per student and lecture, each pinned to a media time or a document page; tapping jumps
  there; maths; edit/delete; Markdown export per lecture or course.
- **Backups:** `VACUUM INTO` once a night into `/data/backups`, keep 7, download from Admin.

## Tasks

1. **Schema** — `StoredFile.size` → BigInt; `Resource.videoFileId/posterFileId/durationSec/progress`;
   tables `Upload`, `MediaProgress`, `Note`; `User.playbackSpeed`. Video types in `sniffKind`
   (mp4, m4v, mov, mkv, webm).
2. **Resumable upload** — `POST /api/video-upload`, `HEAD|PATCH /api/video-upload/[id]`; staff of the
   course only; size limit `MAX_VIDEO_UPLOAD_GB`; wrong offset → 409 with the real offset; finished
   upload is sniffed, stored, becomes a VIDEO resource and queues `transcode-video`; uploads idle for
   48 h are removed. Client uploader with retry and resume after reload.
   *Tests:* permissions per role; chunks in order; resume after a "dropped" chunk; wrong offset; over
   limit; disguised file rejected; 48 h cleanup.
3. **Transcode job** — probe, compress, poster, progress, keep/delete original, failure handling.
   *Tests (real ffmpeg on tiny generated clips):* output is H.264/AAC ≤ 720p with faststart; poster
   exists; original removed / kept per env; a playable original is watchable during processing; a
   broken file → FAILED with a message.
4. **Player and progress** — `MediaPlayer`, `POST /api/progress`, speed on the user, watched bar on
   lecture cards, Home "Continue" for media.
   *Tests:* save/restore position per student and resource; hidden lecture refused; speed validation.
5. **Notes** — service + actions + UI + `GET /api/notes/export`.
   *Tests:* private per student; time/page kept; edit/delete only own; export format; hidden lecture.
6. **Admin** — storage panel (videos / other / free, warning above 80 %), backups (nightly, keep 7,
   download, "back up now"), processing jobs list.
   *Tests:* backup file is a readable database; only 7 kept; download is admin-only and refuses
   names that are not backups; storage summary maths.
7. **Finish** — `tests/e2e/phase2.mjs` (upload with an interrupted connection → compressed playback →
   leave and resume → note jump), README, fresh-context review, fixes, push.
