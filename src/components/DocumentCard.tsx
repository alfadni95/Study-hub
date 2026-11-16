"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "./Icon";

// pdf.js needs the browser, so the viewer is loaded on the client only.
const PdfViewer = dynamic(() => import("./PdfViewer"), { ssr: false });

export type DocumentItem = {
  id: string;
  label: string;
  status: string;
  pdfUrl: string | null;
  originalUrl: string | null;
  initialPage: number;
};

/** A document section: collapsible, with the viewer mounted only while open. */
export function DocumentCard({ item, defaultOpen }: { item: DocumentItem; defaultOpen: boolean }) {
  const t = useTranslations();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="card space-y-3 p-3">
      <button type="button" className="flex min-h-11 w-full items-center gap-2 text-start" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="doc" className="size-5 text-muted" />
        <span className="min-w-0 flex-1 truncate font-medium" dir="auto">{item.label}</span>
        <Icon name={open ? "up" : "down"} className="size-4 text-muted" />
      </button>
      {open && (
        <>
          {item.status === "PROCESSING" && <p className="muted">{t("lecture.processing")}</p>}
          {item.status === "FAILED" && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{t("lecture.failed")}</p>}
          {item.status === "READY" && item.pdfUrl && <PdfViewer fileUrl={item.pdfUrl} resourceId={item.id} initialPage={item.initialPage} />}
          {item.originalUrl && (
            <a href={item.originalUrl} className="btn btn-ghost w-full">
              <Icon name="download" className="size-4" />
              {t("common.downloadOriginal")}
            </a>
          )}
        </>
      )}
    </div>
  );
}
