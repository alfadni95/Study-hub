"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { reportError } from "@/lib/actions/pack";

export type Part = "OBJECTIVES" | "SUMMARY" | "BOARD" | "QUIZ" | "FLASHCARD" | "INFOGRAPHIC" | "MINDMAP" | "EXPLAINER" | "GENERAL_SUMMARY" | "SLIDE_NOTE";

/** "Report an error" under a generated item: opens a small box and sends the report to the staff. */
export function ReportButton({ lectureId, part, itemId }: { lectureId: string; part: Part; itemId?: string }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "sent" | string>("idle");
  const [pending, startTransition] = useTransition();

  if (state === "sent") return <p className="text-xs text-ok" role="status">{t("pack.reportThanks")}</p>;
  if (!open) {
    return (
      <button type="button" className="min-h-9 cursor-pointer text-xs text-muted underline underline-offset-4" onClick={() => setOpen(true)}>
        {t("pack.report")}
      </button>
    );
  }
  return (
    <form
      className="w-full basis-full space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const result = await reportError({ lectureId, part, itemId, message });
          setState(result.error ?? "sent");
        });
      }}
    >
      <textarea
        value={message}
        onChange={(event) => setMessage(event.target.value)}
        rows={2}
        maxLength={2000}
        required
        dir="auto"
        placeholder={t("pack.reportPlaceholder")}
        aria-label={t("pack.report")}
        className="input text-sm"
      />
      <div className="flex gap-2">
        <button type="submit" disabled={pending || !message.trim()} className="btn min-h-9 text-sm">{t("pack.reportSend")}</button>
        <button type="button" className="btn btn-ghost min-h-9 text-sm" onClick={() => setOpen(false)}>{t("common.cancel")}</button>
      </div>
      {state !== "idle" && <p role="alert" className="text-xs text-danger">{t(`errors.${state}`)}</p>}
    </form>
  );
}
