"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { formatSize, ltr } from "@/lib/offline/format";
import { type CacheLike, type SavedMeta, downloadFile, listMeta, offlineSupported, openSaved, removeSaved } from "@/lib/offline/store";

const storedBytes = (m: SavedMeta) => (m.complete ? m.size : Math.min(m.size, m.partsDone * m.partSize));
const pct = (m: SavedMeta) => Math.min(99, Math.floor((storedBytes(m) * 100) / Math.max(m.size, 1)));

/** The files this user saved on this device, with storage used and free (My downloads). */
export function DownloadsList({ userId, channels }: { userId: string; channels: Record<string, number> }) {
  const t = useTranslations();
  const [cache, setCache] = useState<CacheLike | null | undefined>(undefined);
  const [supported, setSupported] = useState(true);
  const [mine, setMine] = useState<SavedMeta[]>([]);
  const [others, setOthers] = useState<SavedMeta[]>([]);
  const [storage, setStorage] = useState<{ used: number; free: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<Record<string, number>>({});

  const load = useCallback(async () => {
    setSupported(offlineSupported());
    const c = await openSaved();
    setCache(c);
    const all = c ? await listMeta(c) : [];
    setMine(all.filter((m) => m.userId === userId).sort((a, b) => b.savedAt.localeCompare(a.savedAt)));
    setOthers(all.filter((m) => m.userId !== userId));
    try {
      const est = await navigator.storage?.estimate?.();
      if (est?.quota != null && est.usage != null) setStorage({ used: est.usage, free: Math.max(0, est.quota - est.usage) });
      setPersisted((await navigator.storage?.persisted?.()) ?? null);
    } catch {
      // not supported: the line is simply left out
    }
  }, [userId]);

  useEffect(() => {
    // Reads the browser's storage once the page is on screen (it cannot run on the server).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const remove = async (ids: string[]) => {
    if (!cache) return;
    for (const id of ids) await removeSaved(cache, id);
    await load();
  };
  const resume = async (m: SavedMeta) => {
    if (!cache || busy[m.fileId] != null) return;
    setBusy((b) => ({ ...b, [m.fileId]: pct(m) }));
    const target = { fileId: m.fileId, userId: m.userId, kind: m.kind, mime: m.mime, size: m.size, label: m.label, lectureId: m.lectureId, courseId: m.courseId, lectureTitle: m.lectureTitle, courseCode: m.courseCode };
    const work = () => downloadFile(cache, target, { onProgress: (d, total) => setBusy((b) => ({ ...b, [m.fileId]: Math.floor((d * 100) / total) })) });
    try {
      if (navigator.locks?.request) await navigator.locks.request(`sh-save-${m.fileId}`, work);
      else await work();
    } catch {
      // stopped again (no connection, no space): the row keeps its partial state
    }
    setBusy((b) => {
      const next = { ...b };
      delete next[m.fileId];
      return next;
    });
    await load();
  };

  if (!supported) return <p className="muted py-4">{t("downloads.unsupported")}</p>;
  if (cache === undefined) return <p className="muted">{t("common.loading")}</p>;
  const othersSize = others.reduce((sum, m) => sum + storedBytes(m), 0);
  const btn = "btn btn-ghost px-3";
  return (
    <div className="space-y-6">
      <section className="space-y-2" data-storage>
        {storage && (
          <>
            <p className="font-medium">{t("downloads.used", { used: ltr(formatSize(storage.used)), free: ltr(formatSize(storage.free)) })}</p>
            <div className="h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
              <div className="h-full rounded-full bg-fg" style={{ width: `${(storage.used * 100) / Math.max(storage.used + storage.free, 1)}%` }} />
            </div>
          </>
        )}
        {persisted != null && <p className={`text-sm ${persisted ? "text-ok" : "text-warn"}`}>{persisted ? t("downloads.persistent") : t("downloads.notPersistent")}</p>}
      </section>

      {mine.length === 0 && <p className="muted">{t("downloads.empty")}</p>}
      {mine.length > 0 && (
        <ul className="rows">
          {mine.map((m) => {
            const progress = busy[m.fileId];
            return (
              <li key={m.fileId} className="flex items-start gap-3.5 py-3.5" data-download={m.fileId} data-state={m.complete ? "saved" : "partial"}>
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-soft">
                  <Icon name={m.kind === "video" ? "video" : m.kind === "audio" ? "audio" : "doc"} />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="leading-snug font-medium"><bdi>{m.label}</bdi></p>
                  <Link href={m.lectureId ? `/lectures/${m.lectureId}` : `/courses/${m.courseId}#files`} className="muted flex items-start gap-2 underline-offset-4 hover:underline">
                    <span className="tag" data-ch={channels[m.courseId]} dir="ltr">{m.courseCode}</span>
                    <span className="min-w-0"><bdi>{m.lectureTitle}</bdi></span>
                  </Link>
                  <p className={`text-sm ${m.complete ? "text-ok" : "text-muted"}`}>
                    {ltr(formatSize(m.size))} · {m.complete ? t("downloads.saved") : t("downloads.partial", { pct: ltr(String(progress ?? pct(m))) })}
                  </p>
                  {!m.complete && (
                    <button type="button" className="btn min-h-9" data-action="continue" disabled={progress != null} onClick={() => void resume(m)}>
                      {t("offline.continue")}
                    </button>
                  )}
                </div>
                <button type="button" className={`${btn} -me-3 text-danger`} data-action="delete" onClick={() => void remove([m.fileId])}>
                  <Icon name="trash" />
                  <span className="sr-only">{t("offline.delete")}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {othersSize > 0 && (
        <p className="flex items-center gap-2 text-sm" data-others>
          <span className="min-w-0 flex-1">{t("downloads.others", { size: ltr(formatSize(othersSize)) })}</span>
          <button type="button" className={`${btn} text-danger`} onClick={() => void remove(others.map((m) => m.fileId))}>{t("downloads.deleteOthers")}</button>
        </p>
      )}

      {mine.length > 0 && (
        <button
          type="button"
          className="btn text-danger"
          data-action="delete-all"
          onClick={() => {
            if (window.confirm(t("downloads.confirmDeleteAll"))) void remove(mine.map((m) => m.fileId));
          }}
        >
          <Icon name="trash" className="size-4" />
          {t("downloads.deleteAll")}
        </button>
      )}
    </div>
  );
}
