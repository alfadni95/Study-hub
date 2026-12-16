"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { deletePastedPart, savePastedPart } from "@/lib/actions/pack";

/**
 * One box for pasting a board (HTML) or a quiz / flashcards (JSON) into a lecture. The site checks
 * it like an upload from Claude and lists every problem, or publishes it to students straight away.
 */
export function PastePartForm({
  lectureId,
  part,
  initial,
  example,
  defaultOpen = false,
}: {
  lectureId: string;
  part: "board" | "mindmap" | "explainer" | "quiz" | "flashcards";
  initial: string;
  example?: string;
  defaultOpen?: boolean;
}) {
  const t = useTranslations();
  const [state, action, pending] = useActionState(savePastedPart, {});
  // Open/closed is the person's choice: the page refreshing after a save must not fold the box
  // (and hide the "saved" message).
  const [open, setOpen] = useState(defaultOpen);
  const [deleted, remove, removing] = useActionState(deletePastedPart, {});
  const text = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (deleted.ok && text.current) text.current.value = "";
  }, [deleted]);
  const problems = state.data?.problems?.split("\n");
  return (
    <details className="rounded-xl border border-line p-3" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-medium">
        {t(`pack.paste.${part}`)}
        {initial && <span className="badge bg-accent-soft text-accent">{t("pack.paste.has")}</span>}
      </summary>
      <form
        className="space-y-2 pt-2"
        data-paste={part}
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          startTransition(() => action(data));
        }}
      >
        <input type="hidden" name="lectureId" value={lectureId} />
        <input type="hidden" name="part" value={part} />
        <textarea
          ref={text}
          name="text"
          defaultValue={initial}
          rows={10}
          dir="ltr"
          spellCheck={false}
          aria-label={t(`pack.paste.${part}`)}
          placeholder={part === "board" || part === "mindmap" || part === "explainer" ? "<!DOCTYPE html>\n<html lang=\"ar\" dir=\"rtl\">\n…" : example}
          className="input font-mono text-xs"
        />
        {example && (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted">{t("pack.paste.example")}</summary>
            <pre dir="ltr" className="mt-2 overflow-x-auto rounded-xl bg-bg p-3 text-xs">{example}</pre>
          </details>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={pending} className="btn btn-primary">{pending ? t("common.loading") : t("pack.paste.save")}</button>
          {initial && (
            <button
              type="button"
              disabled={removing}
              className="btn btn-ghost text-danger"
              data-delete-part={part}
              onClick={() => {
                if (!window.confirm(t("pack.paste.confirmDelete", { part: t(`pack.paste.${part}`) }))) return;
                const data = new FormData();
                data.set("lectureId", lectureId);
                data.set("part", part);
                startTransition(() => remove(data));
              }}
            >
              {t("pack.paste.delete")}
            </button>
          )}
        </div>
        {deleted.ok && !initial && <p role="status" className="text-sm text-ok">{t("pack.paste.deleted")}</p>}
        {deleted.error && <p role="alert" className="text-sm text-danger">{t(`errors.${deleted.error}`)}</p>}
        {state.ok && <p role="status" className="text-sm text-ok">{t("pack.paste.saved")}</p>}
        {state.error && (
          <div role="alert" className="space-y-1 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
            <p>{t(`errors.${state.error}`)}</p>
            {problems && (
              <ul dir="ltr" className="list-disc ps-5 text-xs">
                {problems.map((problem) => <li key={problem}>{problem}</li>)}
              </ul>
            )}
          </div>
        )}
      </form>
    </details>
  );
}
