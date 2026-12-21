"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { formatSize, ltr } from "@/lib/offline/format";
import { DownloadError, PART_SIZE, type SaveTarget, downloadFile, offlineSupported, openSaved, readMeta, removeSaved } from "@/lib/offline/store";

type State =
  | { kind: "checking" }
  | { kind: "unsupported" }
  | { kind: "idle" }
  | { kind: "queued" }
  | { kind: "saving"; pct: number }
  | { kind: "waiting"; pct: number }
  | { kind: "paused"; pct: number }
  | { kind: "saved" }
  | { kind: "noSpace"; need: number }
  | { kind: "failed" };

const pctOf = (partsDone: number, size: number) => Math.min(99, Math.floor((partsDone * PART_SIZE * 100) / Math.max(size, 1)));

/** Asks the browser not to clear saved files when space runs low (once is enough). */
async function askPersistent() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // not supported: My downloads warns about it
  }
}

/**
 * "Save on this device": downloads one stored file into the browser so it plays without data next
 * time (see src/lib/offline/store.ts). Hidden when the browser cannot store files.
 */
export function SaveOffline({ target }: { target: SaveTarget }) {
  const t = useTranslations("offline");
  const [state, setState] = useState<State>({ kind: "checking" });
  const run = useRef<{ ctrl: AbortController; stop: "pause" | "cancel" | null } | null>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onOnline = useRef<(() => void) | null>(null);
  /** Forgets a pending automatic retry (timer and "back online" listener). */
  const clearRetry = () => {
    if (retryTimer.current) clearTimeout(retryTimer.current);
    retryTimer.current = null;
    if (onOnline.current) window.removeEventListener("online", onOnline.current);
    onOnline.current = null;
  };

  useEffect(() => {
    let live = true;
    void (async () => {
      if (!offlineSupported()) return setState({ kind: "unsupported" });
      const cache = await openSaved();
      if (!live) return;
      const meta = cache ? await readMeta(cache, target.fileId).catch(() => null) : null;
      if (!live) return;
      if (!meta || meta.userId !== target.userId) setState({ kind: "idle" });
      else if (meta.complete) setState({ kind: "saved" });
      else setState({ kind: "paused", pct: pctOf(meta.partsDone, meta.size) });
    })();
    return () => {
      live = false;
      run.current?.ctrl.abort(); // leaving the page stops the download; Continue resumes it later
      clearRetry();
    };
  }, [target.fileId, target.userId]);

  async function start(): Promise<void> {
    if (run.current) return;
    clearRetry();
    const cache = await openSaved({ create: true });
    if (!cache) return setState({ kind: "unsupported" });
    const meta = await readMeta(cache, target.fileId).catch(() => null);
    const done = meta && meta.userId === target.userId ? meta.partsDone : 0;
    const remaining = Math.max(0, target.size - done * PART_SIZE);
    try {
      const est = await navigator.storage?.estimate?.();
      if (est?.quota != null && est.usage != null && est.quota - est.usage < remaining * 1.05) return setState({ kind: "noSpace", need: remaining });
    } catch {
      // no estimate: try anyway; a full device stops the download with "quota"
    }
    void askPersistent();

    const ctrl = new AbortController();
    run.current = { ctrl, stop: null };
    setState({ kind: "queued" });
    const work = async () => {
      setState({ kind: "saving", pct: pctOf(done, target.size) });
      await downloadFile(cache, target, {
        signal: ctrl.signal,
        onProgress: (d, total) => setState({ kind: "saving", pct: Math.floor((d * 100) / total) }),
        onRetry: () => setState((s) => ({ kind: "waiting", pct: "pct" in s ? s.pct : 0 })),
      });
    };
    try {
      // One download per file across tabs: a second tab waits for the first.
      if (navigator.locks?.request) await navigator.locks.request(`sh-save-${target.fileId}`, work);
      else await work();
      setState({ kind: "saved" });
    } catch (error) {
      const stop = run.current?.stop;
      const latest = await readMeta(cache, target.fileId).catch(() => null);
      const pct = latest ? pctOf(latest.partsDone, latest.size) : 0;
      if (stop === "cancel") {
        await removeSaved(cache, target.fileId);
        setState({ kind: "idle" });
      } else if (stop === "pause" || (error instanceof DownloadError && error.reason === "aborted")) {
        setState({ kind: "paused", pct });
      } else if (error instanceof DownloadError && error.reason === "quota") {
        setState({ kind: "noSpace", need: Math.max(0, target.size - (latest?.partsDone ?? 0) * PART_SIZE) });
      } else if (error instanceof DownloadError && error.reason === "offline") {
        // Still no connection: continue when the browser says it is back, or try again in a minute.
        setState({ kind: "waiting", pct });
        const again = () => {
          clearRetry();
          void start();
        };
        onOnline.current = again;
        window.addEventListener("online", again);
        retryTimer.current = setTimeout(again, 60_000);
      } else {
        setState({ kind: "failed" });
      }
    } finally {
      run.current = null;
    }
  }

  const stop = (how: "pause" | "cancel") => {
    clearRetry();
    if (run.current) {
      run.current.stop = how;
      run.current.ctrl.abort();
    } else if (how === "cancel") {
      void remove();
    } else {
      setState((s) => ({ kind: "paused", pct: "pct" in s ? s.pct : 0 }));
    }
  };
  const remove = async () => {
    const cache = await openSaved();
    if (cache) await removeSaved(cache, target.fileId);
    setState({ kind: "idle" });
  };

  if (state.kind === "checking" || state.kind === "unsupported") return null;
  const size = ltr(formatSize(target.size));
  const bar = (pct: number) => (
    <span className="block h-1.5 overflow-hidden rounded-full bg-line">
      <span className="block h-full bg-accent transition-all" style={{ width: `${pct}%` }} />
    </span>
  );
  const btn = "btn btn-ghost min-h-9 px-3 text-sm";
  return (
    <div className={state.kind === "idle" ? "" : "min-w-56 flex-1 space-y-1.5 px-2"} data-save-offline={target.fileId} data-state={state.kind} data-size={target.size}>
      {state.kind === "idle" && (
        <button type="button" className="btn btn-ghost px-2" data-action="save" onClick={() => void start()}>
          <Icon name="download" className="size-4" />
          <span>{t("save", { size })}</span>
        </button>
      )}
      {(state.kind === "saving" || state.kind === "queued" || state.kind === "waiting") && (
        <>
          <p className={`text-sm ${state.kind === "waiting" ? "text-warn" : "muted"}`} role="status">
            {state.kind === "queued" ? t("queued") : state.kind === "waiting" ? t("waitingNetwork") : t("saving", { pct: ltr(String(state.pct)) })}
          </p>
          {state.kind !== "queued" && bar(state.pct)}
          <span className="flex gap-2">
            <button type="button" className={btn} data-action="pause" onClick={() => stop("pause")}>{t("pause")}</button>
            <button type="button" className={btn} data-action="cancel" onClick={() => stop("cancel")}>{t("cancel")}</button>
          </span>
        </>
      )}
      {(state.kind === "paused" || state.kind === "failed") && (
        <>
          <p className={`text-sm ${state.kind === "failed" ? "text-danger" : "muted"}`} role="status">
            {state.kind === "failed" ? t("failed") : t("paused", { pct: ltr(String(state.pct)) })}
          </p>
          {state.kind === "paused" && bar(state.pct)}
          <span className="flex gap-2">
            <button type="button" className={btn} data-action="continue" onClick={() => void start()}>{t("continue")}</button>
            <button type="button" className={btn} data-action="delete" onClick={() => void remove()}>{t("delete")}</button>
          </span>
        </>
      )}
      {state.kind === "noSpace" && (
        <p className="text-sm text-danger" role="alert">
          {t("noSpace", { size: ltr(formatSize(state.need)) })}{" "}
          <button type="button" className="underline" data-action="continue" onClick={() => void start()}>{t("continue")}</button>
        </p>
      )}
      {state.kind === "saved" && (
        <p className="flex items-center gap-2 text-sm text-ok">
          <Icon name="check" className="size-4" />
          <span className="flex-1">{t("saved")} · {size}</span>
          <button
            type="button"
            className={btn}
            data-action="delete"
            onClick={() => {
              if (window.confirm(t("confirmDelete"))) void remove();
            }}
          >
            <Icon name="trash" className="size-4" />
            <span className="sr-only">{t("delete")}</span>
          </button>
        </p>
      )}
    </div>
  );
}
