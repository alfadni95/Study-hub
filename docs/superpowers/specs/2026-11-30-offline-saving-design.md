# Save on this device (offline saving) — design

Status: approved by the admin on 30 Nov 2026, including merging into main once all checks pass.

## Intent

Many students (in Sudan) have limited, expensive mobile data. Today a lecture video streams from the
server on every viewing (`preload="metadata"`, Range requests, `Cache-Control: private, max-age=3600`).
Watching a 100 MB video twice costs 200 MB. Students should be able to **save a lecture's video, audio,
slides and course files on their device once**, then replay them with **no data at all for that file**.

The admin chose the **"some connection" case**: when a student opens a saved lecture they usually still
have a (weak or costly) connection. The lecture page itself still loads from the server; only the saved
files come from the device. A fully offline mode (no connection at all) is a possible later phase.

## Goals

- A **"Save on this device"** control on every:
  - lecture video (the compressed copy students watch),
  - audio recording,
  - lecture document (slides PDF),
  - course file (e.g. the reference book).
  It shows the size before saving ("Save on this device · 312 MB").
- The download is made of **small parts (2 MiB Range requests)**:
  - it shows progress and can be paused or cancelled;
  - after a dropped connection it retries by itself while the page is open, and resumes when the
    browser reports it is back online;
  - after the page or browser is closed, the student taps **Continue** and it resumes from the last
    finished part, never from zero.
- Once a file is saved, the player or viewer **plays the device copy and sends no request for that
  file**. The control then reads "Saved on this device ✓" with a delete action.
- A **My downloads** page (`/downloads`, linked from Settings) lists saved and partly saved files with
  course, lecture, size and state. It offers delete for one or all, Continue for partial ones, and shows
  storage used and free (`navigator.storage.estimate()`).
- At the first save the site asks the browser for **persistent storage** (`navigator.storage.persist()`).
  If the browser refuses, My downloads warns that it may clear saved files when space runs low.
- Everything else keeps working as today: position saving, speed, notes, quiz progress and discussion
  (they need the connection, and they are small).
- **Free extra:** the file route sends `Cache-Control: private, no-cache` with `ETag: "<file id>"`. A stored file never changes, since a new upload or re-conversion gets a new id. The browser may keep a file it has opened, but it must ask before reusing it. The server runs the login and access checks and answers `304` with no body when the file is unchanged. (The first draft used `max-age=31536000, immutable`. The final review found that this would let a browser reuse a file for another account, or with no login, without asking. That breaks the anti-goal below.)

## Non-goals (possible later phases)

- Fully offline use with no connection (the page itself, and queueing position saves).
- Downloads that continue after the page is closed (Background Fetch on Chrome Android).
- Lighter versions (480p, audio only) to save data on the first viewing.
- Saving PowerPoint originals, assignment attachments or discussion images.
- Syncing downloads between devices, or the server knowing who saved what.

## Anti-goals

- **Any change to the service worker.** It must keep having no fetch handler. With one, the position
  save sent while leaving a page (`fetch` keepalive) was lost (phase 4 decision).
- A file saved by one account being played for another account on the same browser.
- Old content shown silently after staff replaced a file. Saved copies are keyed by **file id**. A new
  file has a new id, so it simply is not saved yet and streams as usual.

## Approaches

1. **Save in browser storage; the page plays from the device (chosen).** The parts are stored with
   the Cache Storage API. When a file is complete, the page builds a `Blob` from its parts and gives the
   player or viewer a `blob:` URL. The service worker is untouched; no request reaches the server.
2. Service worker serves saved files transparently. Rejected: it brings back the fetch handler that
   broke position saving. Serving video Range responses from a worker is also fragile on iOS Safari.
3. Long cache headers only. Rejected as the solution: browsers keep partial media responses unreliably
   and evict them at will, and the student has no control. Kept only as the free extra above.

## Design

**Storage.** One cache, `sh-saved-v1`.
- Part *n* of file *f* is stored at `/__saved/<f>/<n>`.
- A metadata entry `/__saved/<f>/meta` holds JSON: `{ fileId, userId, kind, mime, size, partSize,
  partsDone, complete, label, lectureId, lectureTitle, courseCode, savedAt }`.
- My downloads reads the metadata entries; no other database is needed.

**Downloading** (client module `src/lib/offline/`, one active download at a time; others wait):
- `GET /api/files/<f>` with `Range: bytes=a-b`, expecting `206` and a `Content-Range` total equal to
  `size`. A `200`, or a total that differs, stops the download with an error.
- After each part: store it, then update `partsDone`. A part is either fully stored or not at all.
- Network error: retry with backoff (2 s, doubling up to 30 s) while the page is open, and also on the
  browser's `online` event.
- Quota error: stop, keep the finished parts, show "Not enough space".
- Before starting, compare `size` with free space from `estimate()`. If it is clearly too small, do not
  start, and say how much space is needed.

**Playing from the device.**
- `savedUrl(fileId, userId)` returns a `blob:` URL when the file is complete **and was saved by this
  user**, otherwise `null`. The caller revokes the URL on unmount.
- `MediaPlayer` and `DocumentCard`/`PdfViewer` resolve this **before** setting `src`/`file`, so not even
  the metadata request goes out for a saved file. The check is local and quick; until it finishes the
  player shows its usual loading state.
- Tracks and document items gain `fileId`, `size` and `mime`, filled from `StoredFile` on the server.

**Where the control appears.**
- Under each video and audio player, and inside each document card (lecture slides and course files).
- Hidden when:
  - a video is still being compressed (`optimizing`), because its file id will change;
  - a document is not `READY`;
  - the browser lacks Cache Storage.

```
┌ Lecture 1 slides ─────────────────────── ▴ ┐
│  [ slide viewer ]                          │
│  ⬇ Download original                       │
│  ⤓ Save on this device · 1.3 MB            │   →  ▓▓▓▓░░ 62 %  Pause · Cancel
└────────────────────────────────────────────┘   →  ✓ Saved on this device · Delete
```

**My downloads** (`/downloads`, a card in Settings links to it):

```
Downloads on this device            Used 412 MB · Free 9.8 GB
IMS · Lecture 2 — video         312 MB   ✓ Saved          Delete
IMS · Course files — Bentley     10 MB   ▓▓░░ 40 %   Continue · Delete
Saved by other accounts on this device: 25 MB          Delete
[ Delete all ]
```

**Accounts.** Every metadata entry records `userId`. Only the current user's copies are played or listed;
other accounts' files appear as one line with a delete button. Logging out keeps the files, because
the device is the student's own.

**Server.** Change the file route's caching as above (`no-cache` + `ETag`, `304` after the checks) (Range support already exists). Add file
sizes to the lecture and course pages' data. No new tables and no new API routes.

**Text.** New keys in both `ar.json` and `en.json`. Logical CSS classes. Sizes are shown in MB with Latin
digits.

## Tests and checks

- **Unit:**
  - the part ranges for a size, including the last short part;
  - the metadata transitions (part done, complete, user mismatch), using an injected fake cache;
  - the file route sends the immutable `Cache-Control`.
- **Browser** (new `tests/e2e/offline.mjs`):
  - a student saves a video and a PDF;
  - the network is cut halfway (Playwright route abort); after a reload, Continue finishes the download
    from the parts already stored, checked by counting requests;
  - with `/api/files/<id>` then blocked, the video plays and seeks, and the PDF opens;
  - My downloads lists both, and deleting one removes its parts;
  - a second account on the same browser does not get the saved copy.
- Before merging: `npm test`, `tsc`, `eslint`, `next build`. Then, on fresh databases, `phase1.mjs`,
  `phase2.mjs` (which guards the position save), `course-files.mjs` and `offline.mjs`.

## Platform notes (to tell students)

- **Chrome on Android:** the main target. Storage is large and persistent once granted.
- **Safari on iPhone:** works. Saved files may be cleared if the site is not opened for a few weeks,
  unless it is installed on the home screen. Very large videos may be slow to open, because Safari
  builds the video from its parts in memory.

## Calls made without the admin (check these)

- If a download finishes while the same page is playing that file from the network, the player keeps
  streaming. The device copy is used from the next time the page opens; switching mid-playback would
  interrupt the student.
- Two tabs never download the same file at once: a Web Lock per file id (`navigator.locks`) makes the
  second tab wait.
- Logging out keeps saved files, because the device is the student's own.
- Saving brings no new exposure: students can already "Download original" for these files.

## Left to the builder

The exact module split under `src/lib/offline/`, the component names, and the retry and backoff details
within the limits above. Also how many failed retries make the control show "Paused, no connection".
