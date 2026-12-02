// Saving lecture files on the student's device (docs/superpowers/specs/2026-11-30-offline-saving-design.md).
// Client-only: a file is downloaded in 2 MiB Range parts into Cache Storage, next to a small JSON
// metadata entry, so a dropped connection or a closed page resumes from the last finished part.
// Players then build a Blob from the parts and play it without asking the server again.

export const PART_SIZE = 2 * 1024 * 1024;
export const CACHE_NAME = "sh-saved-v1";

export type SavedKind = "video" | "audio" | "document";

export type SavedMeta = {
  fileId: string;
  userId: string;
  kind: SavedKind;
  mime: string;
  size: number;
  partSize: number;
  partsDone: number;
  complete: boolean;
  label: string;
  lectureId: string | null;
  courseId: string;
  lectureTitle: string;
  courseCode: string;
  savedAt: string;
};

export type SaveTarget = Omit<SavedMeta, "partSize" | "partsDone" | "complete" | "savedAt">;

/** Where a file belongs, passed by the page to the players and viewers that can save it. */
export type OfflineContext = { userId: string; lectureId: string | null; courseId: string; lectureTitle: string; courseCode: string };

/** The part of the Cache Storage API this module uses (a real `Cache` fits it). */
export interface CacheLike {
  match(key: string): Promise<Response | undefined>;
  put(key: string, res: Response): Promise<void>;
  delete(key: string): Promise<boolean>;
  keys(): Promise<readonly { url: string }[]>;
}

export class DownloadError extends Error {
  constructor(public reason: "aborted" | "quota" | "server" | "offline") {
    super(`download stopped: ${reason}`);
    this.name = "DownloadError";
  }
}

const PREFIX = "/__saved/";
const metaKey = (fileId: string) => `${PREFIX}${fileId}/meta`;
const partKey = (fileId: string, n: number) => `${PREFIX}${fileId}/${n}`;

/** Inclusive byte ranges of the parts of a file of `size` bytes. */
export function partRanges(size: number, partSize = PART_SIZE): [number, number][] {
  const ranges: [number, number][] = [];
  for (let start = 0; start < size; start += partSize) ranges.push([start, Math.min(start + partSize, size) - 1]);
  return ranges;
}

/** Whether this browser can save files at all (Cache Storage, which needs a secure page). */
export const offlineSupported = () => typeof caches !== "undefined";

/**
 * The cache holding saved files, or null in a browser without Cache Storage. Reading never creates
 * it (opening a lecture page must not leave an empty cache behind); only saving passes `create`.
 */
export async function openSaved(opts: { create?: boolean } = {}): Promise<CacheLike | null> {
  if (typeof caches === "undefined") return null;
  try {
    if (!opts.create && !(await caches.has(CACHE_NAME))) return null;
    return await caches.open(CACHE_NAME);
  } catch {
    return null; // e.g. storage disabled in a private window
  }
}

export async function readMeta(cache: CacheLike, fileId: string): Promise<SavedMeta | null> {
  const res = await cache.match(metaKey(fileId));
  return res ? ((await res.json()) as SavedMeta) : null;
}

async function writeMeta(cache: CacheLike, meta: SavedMeta): Promise<void> {
  await cache.put(metaKey(meta.fileId), new Response(JSON.stringify(meta), { headers: { "Content-Type": "application/json" } }));
}

const pathOf = (url: string) => new URL(url, "http://localhost").pathname;

/** Every saved or partly saved file on this device (all accounts). */
export async function listMeta(cache: CacheLike): Promise<SavedMeta[]> {
  const ids = (await cache.keys())
    .map((k) => pathOf(k.url))
    .filter((p) => p.startsWith(PREFIX) && p.endsWith("/meta"))
    .map((p) => p.slice(PREFIX.length, -"/meta".length));
  const metas = await Promise.all(ids.map((id) => readMeta(cache, id)));
  return metas.filter((m): m is SavedMeta => m !== null);
}

/** Deletes a file's parts and metadata. */
export async function removeSaved(cache: CacheLike, fileId: string): Promise<void> {
  const own = (await cache.keys()).map((k) => pathOf(k.url)).filter((p) => p.startsWith(`${PREFIX}${fileId}/`));
  await Promise.all(own.map((p) => cache.delete(p)));
}

/** The saved copy as one Blob, only when it is complete and was saved by `userId`. */
export async function savedBlob(cache: CacheLike, fileId: string, userId: string): Promise<Blob | null> {
  const meta = await readMeta(cache, fileId);
  if (!meta || !meta.complete || meta.userId !== userId) return null;
  const parts: Blob[] = [];
  for (let n = 0; n < partRanges(meta.size, meta.partSize).length; n++) {
    const res = await cache.match(partKey(fileId, n));
    if (!res) return null;
    parts.push(await res.blob());
  }
  return new Blob(parts, { type: meta.mime });
}

const isQuota = (error: unknown) => error instanceof DOMException && error.name === "QuotaExceededError";
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Stores `fn`'s write, turning a full device into DownloadError("quota"). */
async function store(fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (error) {
    if (isQuota(error)) throw new DownloadError("quota");
    throw error;
  }
}

/**
 * Downloads `target` into the cache, resuming from the parts already stored. A network error is
 * retried after 2 s, 4 s, 8 s… (at most 30 s) up to `maxRetries` times in a row, then it stops
 * with "offline"; the parts stored so far stay.
 */
export async function downloadFile(
  cache: CacheLike,
  target: SaveTarget,
  opts: {
    fetch?: typeof fetch;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
    /** Called before each wait to retry a dropped connection (attempt 1, 2, …). */
    onRetry?: (attempt: number) => void;
    wait?: (ms: number) => Promise<void>;
    maxRetries?: number;
  } = {},
): Promise<SavedMeta> {
  const fetchFn = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const wait = opts.wait ?? sleep;
  const maxRetries = opts.maxRetries ?? 6;

  let meta = await readMeta(cache, target.fileId);
  if (meta && (meta.userId !== target.userId || meta.size !== target.size || meta.partSize !== PART_SIZE)) {
    await removeSaved(cache, target.fileId); // another account's copy, or a different file: start again
    meta = null;
  }
  if (!meta) {
    meta = { ...target, partSize: PART_SIZE, partsDone: 0, complete: target.size === 0, savedAt: new Date().toISOString() };
    await store(() => writeMeta(cache, meta!));
  }
  const ranges = partRanges(meta.size, meta.partSize);

  for (let n = meta.partsDone; n < ranges.length; n++) {
    const [a, b] = ranges[n];
    let body: Blob | null = null;
    for (let attempt = 0; body === null; attempt++) {
      if (opts.signal?.aborted) throw new DownloadError("aborted");
      let res: Response;
      try {
        res = await fetchFn(`/api/files/${target.fileId}`, { headers: { Range: `bytes=${a}-${b}` }, signal: opts.signal, credentials: "same-origin" });
      } catch {
        if (opts.signal?.aborted) throw new DownloadError("aborted");
        if (attempt >= maxRetries) throw new DownloadError("offline");
        opts.onRetry?.(attempt + 1);
        await wait(Math.min(2000 * 2 ** attempt, 30000));
        continue;
      }
      const total = Number(/\/(\d+)$/.exec(res.headers.get("Content-Range") ?? "")?.[1]);
      if (res.status !== 206 || total !== meta.size) throw new DownloadError("server");
      const blob = await res.blob();
      if (blob.size !== b - a + 1) throw new DownloadError("server");
      body = blob;
    }
    const part = body;
    await store(() => cache.put(partKey(target.fileId, n), new Response(part, { headers: { "Content-Type": "application/octet-stream" } })));
    meta = { ...meta, partsDone: n + 1, complete: n + 1 === ranges.length };
    const next = meta;
    await store(() => writeMeta(cache, next));
    opts.onProgress?.(n + 1, ranges.length);
  }
  return meta;
}
