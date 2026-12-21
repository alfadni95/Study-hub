"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "./Icon";
import { onOpenDocument } from "./studyBus";
import { SaveOffline } from "./offline/SaveOffline";
import { useSavedUrl } from "./offline/useSavedUrl";
import type { OfflineContext } from "@/lib/offline/store";
import type { SlideNote } from "@/lib/pack";

// pdf.js needs the browser, so the viewer is loaded on the client only.
const PdfViewer = dynamic(() => import("./PdfViewer"), { ssr: false });

export type DocumentItem = {
  id: string;
  label: string;
  status: string;
  pdfUrl: string | null;
  originalUrl: string | null;
  initialPage: number;
  /** false for course files: they have no notes panel. */
  notes?: boolean;
  /** false: the viewer does not remember the page (homework attachments). */
  remember?: boolean;
  /** The PDF students view, for saving it on the device. */
  fileId: string | null;
  size: number | null;
  /** «ترجمة وشرح» for this document's pages, when the study pack has them. */
  slideNotes?: { lectureId: string; slides: SlideNote[] };
};

/** A document section: collapsible, with the viewer mounted only while open. */
export function DocumentCard({ item, defaultOpen, offline }: { item: DocumentItem; defaultOpen: boolean; offline?: OfflineContext }) {
  const t = useTranslations();
  const [open, setOpen] = useState(defaultOpen);
  // A note that points into this document opens it.
  const [pendingPage, setPendingPage] = useState<number | null>(null);
  const saved = useSavedUrl(open && item.status === "READY" ? item.fileId : null, offline?.userId);
  useEffect(
    () =>
      onOpenDocument((anchor) => {
        if (anchor.resourceId !== item.id) return;
        setPendingPage(anchor.page ?? null); // used if the viewer was closed and mounts now
        setOpen(true);
      }),
    [item.id],
  );
  return (
    <div className="card overflow-hidden p-0" data-resource={item.id}>
      <button type="button" className="flex min-h-13 w-full cursor-pointer items-center gap-2 px-4 text-start" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="doc" className="size-5 text-muted" />
        <span className="min-w-0 flex-1 truncate font-medium" dir="auto">{item.label}</span>
        <Icon name={open ? "up" : "down"} className="size-4 text-muted" />
      </button>
      {open && (
        <>
          {item.status === "PROCESSING" && <p className="muted px-4 pb-4">{t("lecture.processing")}</p>}
          {item.status === "FAILED" && <p role="alert" className="mx-4 mb-4 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{t("lecture.failed")}</p>}
          {item.status === "READY" && item.pdfUrl && saved.ready && <PdfViewer fileUrl={saved.url ?? item.pdfUrl} resourceId={item.id} initialPage={pendingPage ?? item.initialPage} notes={item.notes ?? true} remember={item.remember ?? true} slideNotes={item.slideNotes} />}
          <div className="flex flex-wrap items-center gap-x-2 border-t border-line p-2 empty:hidden">
          {offline && item.status === "READY" && item.fileId && item.size ? (
            <SaveOffline target={{ ...offline, fileId: item.fileId, kind: "document", mime: "application/pdf", size: item.size, label: item.label }} />
          ) : null}
          {item.originalUrl && (
            <a href={item.originalUrl} className="btn btn-ghost px-2">
              <Icon name="download" className="size-4" />
              {t("common.downloadOriginal")}
            </a>
          )}
          </div>
        </>
      )}
    </div>
  );
}
