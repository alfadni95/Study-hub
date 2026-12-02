import { describe, expect, test } from "vitest";
import { formatSize } from "@/lib/offline/format";
import { type CacheLike, DownloadError, PART_SIZE, type SaveTarget, downloadFile, listMeta, openSaved, partRanges, readMeta, removeSaved, savedBlob } from "@/lib/offline/store";

// Saving lecture files on the device (docs/superpowers/specs/2026-11-30-offline-saving-design.md).
// Cache Storage and the network are replaced by small in-memory fakes with the same behaviour.

class FakeCache implements CacheLike {
  map = new Map<string, Response>();
  failPut?: () => Error | null;
  async match(key: string) {
    return this.map.get(key)?.clone();
  }
  async put(key: string, res: Response) {
    const err = this.failPut?.();
    if (err) throw err;
    // Keep a copy that can be read many times, like the real cache.
    const body = await res.arrayBuffer();
    this.map.set(key, new Response(body, { status: res.status, headers: res.headers }));
  }
  async delete(key: string) {
    return this.map.delete(key);
  }
  async keys() {
    return [...this.map.keys()].map((k) => ({ url: `http://localhost:3000${k}` }));
  }
}

const MiB = 1024 * 1024;
function bytes(size: number) {
  const b = new Uint8Array(size);
  for (let i = 0; i < size; i++) b[i] = (i * 31 + 7) % 251;
  return b;
}

/** A server for one file that honours Range requests; `fail(n)` makes request n (0-based) fail. */
function fakeServer(data: Uint8Array, opts: { fail?: (n: number) => boolean; status200?: boolean; total?: number } = {}) {
  let n = 0;
  const calls: string[] = [];
  const fetchFn = (async (_url: string, init?: RequestInit) => {
    const i = n++;
    const range = new Headers(init?.headers).get("range") ?? "";
    calls.push(range);
    if (opts.fail?.(i)) throw new TypeError("network error");
    if (opts.status200) return new Response(data.slice(), { status: 200 });
    const m = /bytes=(\d+)-(\d+)/.exec(range)!;
    const a = Number(m[1]), b = Math.min(Number(m[2]), data.length - 1);
    return new Response(data.slice(a, b + 1), { status: 206, headers: { "Content-Range": `bytes ${a}-${b}/${opts.total ?? data.length}` } });
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

const target = (size: number, extra: Partial<SaveTarget> = {}): SaveTarget => ({
  fileId: "f1", userId: "u1", kind: "video", mime: "video/mp4", size, label: "Lecture 1", lectureId: "l1", courseId: "c1",
  lectureTitle: "Lecture 1", courseCode: "IMS", ...extra,
});
const noWait = async () => {};

describe("partRanges", () => {
  test("splits a file into 2 MiB parts with a short last part", () => {
    expect(PART_SIZE).toBe(2 * MiB);
    expect(partRanges(5 * MiB)).toEqual([[0, 2097151], [2097152, 4194303], [4194304, 5242879]]);
    expect(partRanges(0)).toEqual([]);
  });
});

describe("downloadFile", () => {
  test("saves every part; the saved copy equals the file", async () => {
    const data = bytes(5 * MiB);
    const cache = new FakeCache();
    const { fetchFn } = fakeServer(data);
    const meta = await downloadFile(cache, target(data.length), { fetch: fetchFn, wait: noWait });
    expect([meta.complete, meta.partsDone]).toEqual([true, 3]);
    const blob = await savedBlob(cache, "f1", "u1");
    expect(new Uint8Array(await blob!.arrayBuffer())).toEqual(data);
    expect(blob!.type).toBe("video/mp4");
  });

  test("resumes from the last finished part", async () => {
    const data = bytes(5 * MiB);
    const cache = new FakeCache();
    const first = fakeServer(data, { fail: (n) => n === 2 });
    await expect(downloadFile(cache, target(data.length), { fetch: first.fetchFn, wait: noWait, maxRetries: 0 })).rejects.toMatchObject({ reason: "offline" });
    expect((await readMeta(cache, "f1"))!.partsDone).toBe(2);
    const second = fakeServer(data);
    const meta = await downloadFile(cache, target(data.length), { fetch: second.fetchFn, wait: noWait });
    expect(second.calls).toEqual(["bytes=4194304-5242879"]);
    expect(meta.complete).toBe(true);
    expect(new Uint8Array(await (await savedBlob(cache, "f1", "u1"))!.arrayBuffer())).toEqual(data);
  });

  test("retries a dropped connection with growing waits", async () => {
    const data = bytes(MiB);
    const cache = new FakeCache();
    const waits: number[] = [];
    const { fetchFn } = fakeServer(data, { fail: (n) => n < 2 });
    const meta = await downloadFile(cache, target(data.length), { fetch: fetchFn, wait: async (ms) => void waits.push(ms) });
    expect(waits).toEqual([2000, 4000]);
    expect(meta.complete).toBe(true);
  });

  test("tells the page each time it waits to retry", async () => {
    const data = bytes(MiB);
    const retries: number[] = [];
    const { fetchFn } = fakeServer(data, { fail: (n) => n < 2 });
    await downloadFile(new FakeCache(), target(data.length), { fetch: fetchFn, wait: noWait, onRetry: (attempt) => void retries.push(attempt) });
    expect(retries).toEqual([1, 2]);
  });

  test("the waits stop growing at 30 s", async () => {
    const data = bytes(MiB);
    const waits: number[] = [];
    const { fetchFn } = fakeServer(data, { fail: (n) => n < 6 });
    await downloadFile(new FakeCache(), target(data.length), { fetch: fetchFn, wait: async (ms) => void waits.push(ms), maxRetries: 10 });
    expect(waits).toEqual([2000, 4000, 8000, 16000, 30000, 30000]);
  });

  test('a whole-file answer (200) stops with "server" and saves nothing wrong', async () => {
    const data = bytes(3 * MiB);
    const cache = new FakeCache();
    const { fetchFn } = fakeServer(data, { status200: true });
    await expect(downloadFile(cache, target(data.length), { fetch: fetchFn, wait: noWait })).rejects.toMatchObject({ reason: "server" });
    expect(await savedBlob(cache, "f1", "u1")).toBeNull();
    expect((await readMeta(cache, "f1"))?.partsDone ?? 0).toBe(0);
  });

  test('a different total size stops with "server"', async () => {
    const data = bytes(3 * MiB);
    const { fetchFn } = fakeServer(data, { total: 999 });
    await expect(downloadFile(new FakeCache(), target(data.length), { fetch: fetchFn, wait: noWait })).rejects.toBeInstanceOf(DownloadError);
  });

  test('an aborted download stops with "aborted" and keeps its parts', async () => {
    const data = bytes(5 * MiB);
    const cache = new FakeCache();
    const ctrl = new AbortController();
    const { fetchFn } = fakeServer(data);
    const err = await downloadFile(cache, target(data.length), {
      fetch: fetchFn, wait: noWait, signal: ctrl.signal,
      onProgress: (done) => { if (done === 1) ctrl.abort(); },
    }).catch((e) => e);
    expect(err).toMatchObject({ reason: "aborted" });
    expect((await readMeta(cache, "f1"))!.partsDone).toBe(1);
  });

  test('a full device stops with "quota" and keeps the parts so far', async () => {
    const data = bytes(5 * MiB);
    const cache = new FakeCache();
    let puts = 0;
    cache.failPut = () => (++puts > 3 ? new DOMException("full", "QuotaExceededError") : null);
    const { fetchFn } = fakeServer(data);
    await expect(downloadFile(cache, target(data.length), { fetch: fetchFn, wait: noWait })).rejects.toMatchObject({ reason: "quota" });
    expect((await readMeta(cache, "f1"))!.partsDone).toBeGreaterThan(0);
  });

  test("reports progress after each part", async () => {
    const data = bytes(5 * MiB);
    const seen: [number, number][] = [];
    const { fetchFn } = fakeServer(data);
    await downloadFile(new FakeCache(), target(data.length), { fetch: fetchFn, wait: noWait, onProgress: (d, t) => void seen.push([d, t]) });
    expect(seen).toEqual([[1, 3], [2, 3], [3, 3]]);
  });
});

describe("reading and removing saved files", () => {
  test("another account, or an unfinished file, gets no saved copy", async () => {
    const data = bytes(MiB);
    const cache = new FakeCache();
    await downloadFile(cache, target(data.length), { fetch: fakeServer(data).fetchFn, wait: noWait });
    expect(await savedBlob(cache, "f1", "someone-else")).toBeNull();
    const big = bytes(5 * MiB);
    await downloadFile(cache, target(big.length, { fileId: "f2" }), { fetch: fakeServer(big, { fail: (n) => n === 1 }).fetchFn, wait: noWait, maxRetries: 0 }).catch(() => {});
    expect(await savedBlob(cache, "f2", "u1")).toBeNull();
  });

  test("listMeta lists every saved or partly saved file; removeSaved deletes one file's keys only", async () => {
    const cache = new FakeCache();
    const a = bytes(3 * MiB), b = bytes(MiB);
    await downloadFile(cache, target(a.length), { fetch: fakeServer(a).fetchFn, wait: noWait });
    await downloadFile(cache, target(b.length, { fileId: "f2", kind: "document", mime: "application/pdf" }), { fetch: fakeServer(b).fetchFn, wait: noWait });
    expect((await listMeta(cache)).map((m) => m.fileId).sort()).toEqual(["f1", "f2"]);
    await removeSaved(cache, "f1");
    const keys = (await cache.keys()).map((k) => new URL(k.url).pathname);
    expect(keys.some((k) => k.startsWith("/__saved/f1/"))).toBe(false);
    expect(keys.filter((k) => k.startsWith("/__saved/f2/")).length).toBe(2); // one part + meta
  });
});

describe("formatSize", () => {
  test("MB with one decimal below 10, GB above 1024 MB", () => {
    expect(formatSize(524288)).toBe("0.5 MB");
    expect(formatSize(327155712)).toBe("312 MB");
    expect(formatSize(1395864371)).toBe("1.3 GB");
  });
  test("files under 0.1 MB are shown in KB, never as 0 MB", () => {
    expect(formatSize(35452)).toBe("35 KB");
    expect(formatSize(300)).toBe("1 KB");
  });
});

describe("openSaved", () => {
  test("openSaved only creates the cache when saving", async () => {
    const opened: string[] = [];
    const names = new Set<string>();
    const fake = {
      has: async (name: string) => names.has(name),
      open: async (name: string) => {
        opened.push(name);
        names.add(name);
        return new FakeCache();
      },
    };
    const g = globalThis as unknown as { caches?: unknown };
    const before = g.caches;
    g.caches = fake;
    try {
      expect(await openSaved()).toBeNull();
      expect(opened).toEqual([]);
      expect(await openSaved({ create: true })).not.toBeNull();
      expect(opened).toEqual(["sh-saved-v1"]);
      expect(await openSaved()).not.toBeNull(); // exists now, so reading opens it
    } finally {
      g.caches = before;
    }
  });
});
