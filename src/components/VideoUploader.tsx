"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";

type State = { phase: "idle" } | { phase: "uploading"; percent: number; retrying: boolean } | { phase: "done" } | { phase: "error"; message: string };

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Uploads a large video in 8 MB pieces. If the connection drops it asks the server how much
 * arrived and continues from there; choosing the same file again after closing the page
 * continues the earlier upload too.
 */
export function VideoUploader({ lectureId, maxGb }: { lectureId: string; maxGb: number }) {
  const t = useTranslations("manage");
  const router = useRouter();
  const [state, setState] = useState<State>({ phase: "idle" });
  const cancelled = useRef(false);
  const uploadId = useRef<string | null>(null);
  const forget = useRef<(() => void) | null>(null);

  async function upload(file: File) {
    cancelled.current = false;
    const key = `sh_upload:${lectureId}:${file.name}:${file.size}:${file.lastModified}`;
    const remember = (id: string | null) => {
      try {
        if (id) window.localStorage.setItem(key, id);
        else window.localStorage.removeItem(key);
      } catch {
        // without storage the upload still works, it just cannot continue after a reload
      }
    };
    forget.current = () => remember(null);
    let id: string | null = null;
    let offset = 0;
    let chunkSize = 8 * 1024 * 1024;
    try {
      id = window.localStorage.getItem(key);
    } catch {
      id = null;
    }

    // Continue an earlier upload of this same file, if the server still has it.
    if (id) {
      const res = await fetch(`/api/video-upload/${id}`).catch(() => null);
      if (res?.ok) {
        const known = await res.json();
        if (known.done) return finished(remember); // it had already completed
        offset = known.offset;
      } else id = null;
    }
    if (!id) {
      const res = await fetch("/api/video-upload", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lectureId, name: file.name, size: file.size }),
      }).catch(() => null);
      if (!res?.ok) {
        return setState({ phase: "error", message: problem(res?.status, file.name) });
      }
      const created = await res.json();
      id = created.id as string;
      chunkSize = created.chunkSize;
      remember(id);
    }
    uploadId.current = id;

    let failures = 0;
    while (offset < file.size && !cancelled.current) {
      setState({ phase: "uploading", percent: Math.floor((offset / file.size) * 100), retrying: failures > 0 });
      let res: Response | null = null;
      try {
        res = await fetch(`/api/video-upload/${id}`, {
          method: "PATCH",
          headers: { "upload-offset": String(offset), "content-type": "application/offset+octet-stream" },
          body: file.slice(offset, offset + chunkSize),
          signal: AbortSignal.timeout(120_000), // a connection that has gone silent counts as dropped
        });
      } catch {
        res = null; // connection dropped
      }
      if (res?.ok) {
        const body = await res.json();
        offset = body.offset;
        failures = 0;
        if (body.done) break;
        continue;
      }
      if (res?.status === 409) {
        offset = (await res.json()).offset; // the server has a different amount: continue from there
        continue;
      }
      if (res && [401, 403, 404, 413, 415, 507].includes(res.status)) {
        if (res.status !== 507) remember(null); // after freeing space the same upload can continue
        return setState({ phase: "error", message: problem(res.status, file.name) });
      }
      // Network trouble or a server hiccup: wait (1 s, 2 s, 4 s … up to 30 s), ask where we are, go on.
      failures += 1;
      setState({ phase: "uploading", percent: Math.floor((offset / file.size) * 100), retrying: true });
      await wait(Math.min(30_000, 1000 * 2 ** Math.min(failures - 1, 5)));
      const status = await fetch(`/api/video-upload/${id}`, { signal: AbortSignal.timeout(30_000) }).catch(() => null);
      if (status?.ok) {
        const known = await status.json();
        if (known.done) break; // the last chunk did arrive; only its answer was lost
        offset = known.offset;
      } else if (status?.status === 404) {
        remember(null);
        return setState({ phase: "error", message: t("uploadFailed", { name: file.name }) });
      }
    }
    if (cancelled.current) return;
    finished(remember);
  }

  function finished(remember: (id: string | null) => void) {
    remember(null);
    uploadId.current = null;
    setState({ phase: "done" });
    router.refresh();
  }

  const problem = (status: number | undefined, name: string) =>
    status === 413 ? t("videoTooBig") : status === 415 ? t("videoRejected") : status === 507 ? t("noSpace") : t("uploadFailed", { name });

  return (
    <div className="space-y-2">
      <label className="label" htmlFor="video-file">{t("video")}</label>
      <input
        id="video-file"
        type="file"
        accept=".mp4,.m4v,.mov,.mkv,.webm,video/*"
        disabled={state.phase === "uploading"}
        className="input py-2 file:me-3 file:rounded-lg file:border-0 file:bg-accent-soft file:px-3 file:py-1 file:text-accent"
        onChange={(event) => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          if (file) void upload(file).finally(() => (input.value = ""));
        }}
      />
      {state.phase === "uploading" ? (
        <div className="space-y-2" data-upload-percent={state.percent}>
          <p className={state.retrying ? "text-sm text-warn" : "muted"} role="status">
            {state.retrying ? t("retrying") : t("videoUploading", { pct: state.percent })}
          </p>
          <div className="h-2 overflow-hidden rounded-full bg-line">
            <div className="h-full bg-accent transition-all" style={{ width: `${state.percent}%` }} />
          </div>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              cancelled.current = true;
              if (uploadId.current) void fetch(`/api/video-upload/${uploadId.current}`, { method: "DELETE" }).catch(() => undefined);
              forget.current?.();
              setState({ phase: "idle" });
            }}
          >
            {t("cancelUpload")}
          </button>
        </div>
      ) : (
        <p className="muted">{t("videoHint", { gb: maxGb })}</p>
      )}
      {state.phase === "done" && <p className="text-sm text-ok" role="status">{t("videoDone")}</p>}
      {state.phase === "error" && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{state.message}</p>}
    </div>
  );
}
