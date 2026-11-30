# Offline Saving Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a student save a lecture video, audio, slides PDF or course file on their device once
and replay it with no data used for that file.

**Architecture:** A client-only module (`src/lib/offline/`) downloads a stored file in 2 MiB Range
parts into Cache Storage, with metadata per file. Players and viewers ask it for a `blob:` URL before
loading, and stream from the server only when no complete copy saved by this user exists. The service
worker is not changed. The server only changes one header and passes file sizes to the pages.

**Tech Stack:** Next.js (see AGENTS.md), React client components, Cache Storage, Web Locks,
StorageManager, vitest (node), Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-11-30-offline-saving-design.md`

## Global Constraints

- `public/sw.js` must not change (no fetch handler).
- Part size `2 * 1024 * 1024` bytes. Cache name `sh-saved-v1`. Keys: `/__saved/<fileId>/<n>` and `/__saved/<fileId>/meta`.
- Retry backoff: 2 s, doubling, capped at 30 s.
- File route header: `Cache-Control: private, max-age=31536000, immutable`.
- Texts in both `src/i18n/ar.json` and `src/i18n/en.json`. Logical CSS classes. Sizes in MB with Latin digits.
- A saved copy is used or listed only when `meta.userId` equals the current user's id.
- No new dependencies, tables or API routes.

## Review Focus

1. A video still being compressed (`optimizing`): no save control, since its file id will change. (Task 3 e2e asserts it.)
2. A part arriving as `200` instead of `206`, or with a different total: the download stops with an error and saves no wrong bytes. (Task 1 test.)
3. The device storage running out mid-download: the parts so far are kept, and the control says "Not enough space". (Task 1 test, quota.)
4. Another account on the same browser: it streams from the server and does not see the other account's items. (Task 5 e2e.)
5. Position saving on leaving the page still works. (Task 5 runs `phase2.mjs`.)

---

### Task 1: The offline store and downloader

**Files:**
- Create: `src/lib/offline/store.ts`, `src/lib/offline/format.ts`
- Test: `tests/offline-store.test.ts`

**Interfaces (produces):**
- `export const PART_SIZE = 2 * 1024 * 1024; export const CACHE_NAME = "sh-saved-v1";`
- `export type SavedKind = "video" | "audio" | "document";`
- `export type SavedMeta = { fileId: string; userId: string; kind: SavedKind; mime: string; size: number; partSize: number; partsDone: number; complete: boolean; label: string; lectureId: string | null; courseId: string; lectureTitle: string; courseCode: string; savedAt: string }`
- `export type SaveTarget = Omit<SavedMeta, "partSize" | "partsDone" | "complete" | "savedAt">`
- `export interface CacheLike { match(key: string): Promise<Response | undefined>; put(key: string, res: Response): Promise<void>; delete(key: string): Promise<boolean>; keys(): Promise<readonly { url: string }[]> }`
- `export function partRanges(size: number, partSize?: number): [number, number][]` (inclusive byte ranges)
- `export function openSaved(): Promise<CacheLike | null>` (null when `caches` is missing)
- `export function readMeta(cache, fileId): Promise<SavedMeta | null>`, `export function listMeta(cache): Promise<SavedMeta[]>`, `export function removeSaved(cache, fileId): Promise<void>`
- `export function savedBlob(cache, fileId, userId): Promise<Blob | null>` (complete and same user only)
- `export class DownloadError extends Error { constructor(public reason: "aborted" | "quota" | "server" | "offline") }`
- `export function downloadFile(cache, target: SaveTarget, opts?: { fetch?: typeof fetch; signal?: AbortSignal; onProgress?: (done: number, total: number) => void; wait?: (ms: number) => Promise<void>; maxRetries?: number }): Promise<SavedMeta>`
  It resumes from `meta.partsDone`, writes each part and then the meta, and retries network errors
  with the backoff (default `maxRetries` 6, then `offline`).
- `format.ts`: `export function formatSize(bytes: number): string` → `"0.5 MB"`, `"312 MB"`, `"1.3 GB"` (one decimal below 10).

- [ ] **Step 1: Failing tests** in `tests/offline-store.test.ts`, with a Map-backed fake `CacheLike` and a fake fetch that serves a `Uint8Array` with Range support:
  - `partRanges(5 * 1024 * 1024)` → `[[0, 2097151], [2097152, 4194303], [4194304, 5242879]]`; `partRanges(0)` → `[]`
  - `downloadFile` saves all parts; `savedBlob(cache, id, "u1")` bytes equal the source; meta `{ complete: true, partsDone: 3 }`
  - `resumes from the last finished part`: the first run fails on part 3 (`maxRetries: 0`) and leaves `partsDone: 2`; the second run makes exactly 1 fetch
  - `retries with backoff`: fetch fails twice, then works; `wait` was called with `[2000, 4000]`
  - `a 200 or a wrong total stops with "server"`; the parts saved so far stay valid
  - `an aborted signal stops with "aborted"`; `cache.put` throwing `DOMException("…", "QuotaExceededError")` stops with `"quota"`
  - `savedBlob` returns null for another user and for an incomplete file; `removeSaved` deletes every key of that file only
  - `formatSize(524288)` → `"0.5 MB"`, `formatSize(327155712)` → `"312 MB"`, `formatSize(1395864371)` → `"1.3 GB"`
- [ ] **Step 2:** `npx vitest run tests/offline-store.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement `store.ts` and `format.ts` (no server imports; safe for client bundles).
- [ ] **Step 4:** Test PASS; `npm test`, `npx tsc --noEmit`, `npx eslint src tests` clean.
- [ ] **Step 5:** Commit `Offline saving: store and resumable downloader`.

### Task 2: Server: long cache header and file details for the pages

**Files:**
- Modify: `src/app/api/files/[id]/route.ts`, `src/lib/services/content.ts` (`getLecture` includes `videoFile`; `listCourseFiles` includes `pdfFile`), `src/app/(app)/lectures/[id]/page.tsx`, `src/app/(app)/courses/[id]/page.tsx`
- Test: `tests/files.test.ts`

**Interfaces (produces):**
- `Track` (MediaPlayer) gains `fileId: string; size: number; mime: string`.
- `DocumentItem` gains `fileId: string | null; size: number | null; mime: string` (the PDF students view).
- Pages pass `offline: { userId: string; lectureId: string | null; courseId: string; lectureTitle: string; courseCode: string }` to `MediaPlayer` and `DocumentCard` (course files: `lectureId: null`, `lectureTitle` = the course files heading).

- [ ] **Step 1:** Failing test in `tests/files.test.ts`: `served files may be kept by the browser` → `Cache-Control` is `private, max-age=31536000, immutable`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Change the header; extend includes and page data (sizes: `Number(file.size)`). Video `optimizing` stays as today.
- [ ] **Step 4:** `npm test`, `tsc`, `eslint` clean. **Step 5:** Commit `Offline saving: long cache header and file details for pages`.

### Task 3: The save control and playing from the device

**Files:**
- Create: `src/components/offline/SaveOffline.tsx`, `src/components/offline/useSavedUrl.ts`
- Modify: `src/components/MediaPlayer.tsx`, `src/components/DocumentCard.tsx`, `src/i18n/ar.json`, `src/i18n/en.json`
- Test: `tests/e2e/offline.mjs` (first half)

**Interfaces:**
- Consumes Task 1's store, and Task 2's `Track`, `DocumentItem` and `offline` props.
- `useSavedUrl(fileId: string | null, userId: string): { ready: boolean; url: string | null }`: resolves once; revokes the URL on unmount.
- `<SaveOffline target={SaveTarget} />`. States: hidden (no Cache Storage), idle `offline.save` with size, `saving` with % and Pause/Cancel, `paused` with Continue/Delete, `waitingNetwork` (resumes on `online`), `saved` with Delete, `noSpace`, `failed`. On the first save it calls `navigator.storage.persist()`. It runs inside `navigator.locks.request("sh-save-" + fileId)` when available. Before starting it compares free space from `estimate()`.
- `MediaPlayer`: renders `<Media>` without `src` until `useSavedUrl` is ready, then uses the saved URL or `track.src`. Renders `<SaveOffline>` under the player unless `track.optimizing != null`. `DocumentCard` does the same for `PdfViewer` (`fileUrl`) when `status === "READY"`.
- i18n namespace `offline` (both languages): `save` ("Save on this device · {size}"), `saving` ("Saving… {pct}%"), `pause`, `continue`, `cancel`, `saved` ("Saved on this device"), `delete`, `waitingNetwork` ("No connection — it will continue when you are back online"), `noSpace` ("Not enough space: {size} needed"), `failed` ("Could not save. Try again later."), `queued` ("Waiting…").

- [ ] **Step 1: Failing e2e (part 1)** in `tests/e2e/offline.mjs`. Same structure as `phase2.mjs`.
  - Generate a web-playable noise MP4 with ffmpeg that stays above 3 parts after compression; assert the compressed size is > 6 MiB.
  - Admin uploads it and `slides.pdf` to a lecture. While the video is compressing, the student sees no save control under it. After it is READY:
    - the student taps save;
    - `page.route` aborts `/api/files/<id>` after 2 parts; the control shows `waitingNetwork`;
    - after a reload, Continue makes only the remaining requests (counted);
    - the control shows `saved`.
  - The same for the PDF.
  - With `/api/files/*` routed to `abort`: after a reload the video plays (`currentTime` passes 1 s and seek works) and the PDF canvas renders.
- [ ] **Step 2:** Run on a fresh dev server → FAIL (no control).
- [ ] **Step 3:** Implement the hook, the control and the integration, plus the i18n keys.
- [ ] **Step 4:** e2e part 1 passes; `npm test` (i18n keys), `tsc`, `eslint` clean.
- [ ] **Step 5:** Commit `Offline saving: save control, playing from the device`.

### Task 4: My downloads page

**Files:**
- Create: `src/app/(app)/downloads/page.tsx` (server: requires the user, renders the client list with `userId`), `src/components/offline/DownloadsList.tsx`
- Modify: `src/app/(app)/settings/page.tsx` (card linking to `/downloads`), i18n files
- Test: `tests/e2e/offline.mjs` (second half)

**Interfaces:** consumes `listMeta`, `removeSaved`, `downloadFile` and `formatSize`. Each row:
- label and `courseCode · lectureTitle`, linking to `/lectures/<lectureId>`, or `/courses/<courseId>#files` for a course file;
- size and state, with Continue (resumes via `downloadFile`) and Delete.

The header shows used and free space from `estimate()`, and whether storage is persistent (`navigator.storage.persisted()`). One line summarises other accounts' files (total MB, with Delete). The page also has a Delete all button.

i18n keys `downloads.*`: `title`, `empty`, `used` ("Used {used} · Free {free}"), `persistent`, `notPersistent`, `others` ("Saved by other accounts on this device: {size}"), `deleteAll`, `settingsLink`.

- [ ] **Step 1: Failing e2e (part 2):**
  - My downloads lists the video and the PDF as saved; deleting the PDF removes its row and its cache keys;
  - a second student in the same browser context sees an empty list plus the "other accounts" line, and their lecture page streams (a request to `/api/files/<videoId>` happens).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** e2e passes; unit tests, `tsc` and `eslint` clean.
- [ ] **Step 5:** Commit `Offline saving: My downloads page`.

### Task 5: Verify, ship

- [ ] **Step 1:** `npm test`, `npx tsc --noEmit`, `npx eslint src tests`, `npx next build`.
- [ ] **Step 2:** On a fresh database each, with `next start`: `phase1.mjs`, `phase2.mjs`, `course-files.mjs` and `offline.mjs` → all "passed".
- [ ] **Step 3:** Add the README test-table row and a `PROGRESS.md` line. Self-review the whole branch, then merge to `main` and push (this deploys).
- [ ] **Step 4:** Wait until the live site serves the new version (`tools/hub courses` answers and `curl -s -o /dev/null -w "%{http_code}" $HUB_URL/downloads` is a redirect to login, not an error), then tell the admin to try saving one video on a phone.
