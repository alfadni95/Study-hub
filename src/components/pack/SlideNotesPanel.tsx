"use client";

import { useTranslations } from "next-intl";
import type { SlideNote } from "@/lib/pack";
import { Icon } from "../Icon";
import { ReportButton } from "./ReportButton";
import { SummarySheet } from "./SummarySheet";

/**
 * «ترجمة وشرح» under the slide on screen: its Arabic translation and simple explanation. The
 * buttons turn the slide itself (the viewer and this panel always show the same page).
 */
export function SlideNotesPanel({
  lectureId,
  slides,
  page,
  pages,
  onGo,
}: {
  lectureId: string;
  slides: SlideNote[];
  page: number;
  pages: number;
  onGo: (page: number) => void;
}) {
  const t = useTranslations("pack");
  const note = slides.find((slide) => slide.page === page);
  return (
    <section className="space-y-3 rounded-xl border border-line bg-bg p-3" data-slide-notes data-page={page} aria-live="polite">
      <header className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted">{t("slideNoteHeading", { page, pages })}</span>
        <span className="badge bg-warn-soft text-warn" title={t("aiHint")} data-ai-label>
          ✦ {t("ai")}
        </span>
      </header>
      {note ? (
        <div lang="ar" dir="rtl" className="space-y-3">
          <h3 className="font-semibold">{note.title}</h3>
          {note.translation && (
            <div className="space-y-1" data-slide-translation>
              <h4 className="text-xs font-semibold text-muted">{t("slideTranslation")}</h4>
              <SummarySheet text={note.translation} />
            </div>
          )}
          <div className="space-y-1" data-slide-explanation>
            <h4 className="text-xs font-semibold text-muted">{t("slideExplanation")}</h4>
            <SummarySheet text={note.explanation} />
          </div>
          <ReportButton key={page} lectureId={lectureId} part="SLIDE_NOTE" itemId={String(page)} />
        </div>
      ) : (
        <p className="muted text-sm">{t("slideNoteMissing")}</p>
      )}
      <div className="flex items-center justify-between gap-2">
        <button type="button" className="btn px-3 text-sm" disabled={page <= 1} onClick={() => onGo(page - 1)} data-slide-prev>
          <Icon name="chevron" className="size-4 rotate-180 rtl:rotate-0" />
          {t("prevSlide")}
        </button>
        <button type="button" className="btn px-3 text-sm" disabled={page >= pages} onClick={() => onGo(page + 1)} data-slide-next>
          {t("nextSlide")}
          <Icon name="chevron" className="size-4 rtl:rotate-180" />
        </button>
      </div>
    </section>
  );
}
