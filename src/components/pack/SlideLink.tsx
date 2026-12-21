"use client";

import { useTranslations } from "next-intl";
import { jumpTo } from "../studyBus";

/** "See slide 14": opens the lecture's document at the page a question or card came from. */
export function SlideLink({ documentId, page }: { documentId: string | null; page: number }) {
  const t = useTranslations("pack");
  if (!documentId) return <span className="text-xs text-muted">{t("seeSlide", { page })}</span>;
  return (
    <button type="button" className="min-h-11 cursor-pointer text-sm font-semibold underline underline-offset-4" onClick={() => jumpTo({ resourceId: documentId, page })}>
      {t("seeSlide", { page })}
    </button>
  );
}
