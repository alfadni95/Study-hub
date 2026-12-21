"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import { Icon } from "../Icon";

const LABELS = {
  board: { title: "pack.board", hint: "pack.boardHint", open: "pack.openBoard", error: "pack.boardError" },
  mindmap: { title: "pack.mindmap", hint: "pack.mindmapHint", open: "pack.openMindmap", error: "pack.mindmapError" },
  explainer: { title: "pack.explainer", hint: "pack.explainerHint", open: "pack.openExplainer", error: "pack.explainerError" },
} as const;

/**
 * Added to the end of the page. In a `srcdoc` frame a link to a part of the page (`#t2`, a table of
 * contents) is resolved against this site's address, so it would load the site in the frame. It scrolls
 * there instead, which also leaves no steps in the history between the student and Back.
 */
const IN_PAGE_LINKS = `<script>
addEventListener("click", function (event) {
  var link = event.target.closest && event.target.closest('a[href^="#"]');
  if (!link || event.defaultPrevented) return;
  event.preventDefault();
  var id = link.getAttribute("href").slice(1), part = document.getElementById(id);
  if (part) part.scrollIntoView();
  else if (!id || id === "top") scrollTo(0, 0);
});
</script>`;

/**
 * The interactive board, the mind map or the detailed explanation, opened over the whole screen. It is
 * untrusted generated HTML, so it only ever runs inside an iframe with `sandbox="allow-scripts
 * allow-popups"` (never allow-same-origin): it cannot read cookies or touch the site. The HTML is
 * fetched as text and handed over with `srcdoc`. Closing only hides it, so it opens again as it was.
 */
export function BoardFrame({ lectureId, part = "board", lead = false, foot }: { lectureId: string; part?: keyof typeof LABELS; /** The page's main step: on the course's colour. */ lead?: boolean; foot?: ReactNode }) {
  const t = useTranslations();
  const [html, setHtml] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  /** Opening adds a step to the history, so that the phone's Back closes this and not the lecture. */
  const stepped = useRef(false);

  useEffect(() => {
    const onBack = () => {
      if (!stepped.current) return;
      stepped.current = false;
      dialog.current?.close();
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, []);

  const open = async () => {
    if (html === null) {
      setState("loading");
      const response = await fetch(`/api/packs/${lectureId}/${part}`).catch(() => null);
      const text = response?.ok ? await response.text().catch(() => null) : null;
      if (text === null) return setState("error");
      flushSync(() => {
        setHtml(text + IN_PAGE_LINKS);
        setState("idle");
      });
    }
    if (!dialog.current || dialog.current.open) return;
    // It took a while and the student is in another tab by now: a dialog there would block the page unseen.
    if (!button.current?.getClientRects().length) return;
    window.history.pushState(null, "");
    stepped.current = true;
    dialog.current.showModal();
  };

  return (
    <>
      <div className={lead ? "field space-y-3 p-5" : "flex h-full flex-col items-start gap-2 rounded-2xl bg-soft p-4"}>
        <div className="space-y-1">
          <h2 className={lead ? "font-title text-2xl font-bold" : "h2"}>{t(LABELS[part].title)}</h2>
          <p className="text-sm text-muted">{t(LABELS[part].hint)}</p>
        </div>
        <button ref={button} type="button" className={`btn btn-primary ${lead ? "" : "mt-auto"}`} disabled={state === "loading"} onClick={() => void open()}>
          {state === "loading" ? t("common.loading") : t(LABELS[part].open)}
        </button>
        {state === "error" && <p role="alert" className="text-sm font-medium text-danger">{t(LABELS[part].error)}</p>}
        {foot}
      </div>
      <dialog
        ref={dialog}
        aria-label={t(LABELS[part].title)}
        onClose={() => {
          if (!stepped.current) return;
          stepped.current = false;
          window.history.back();
        }}
        className="m-0 h-dvh max-h-none w-screen max-w-none flex-col bg-bg text-fg open:flex"
      >
        <div className="flex items-center gap-2 border-b border-line ps-4 pe-1 pt-[env(safe-area-inset-top)]">
          <p className="h2 min-w-0 flex-1 truncate py-2">{t(LABELS[part].title)}</p>
          <button type="button" className="btn btn-ghost px-3" onClick={() => dialog.current?.close()}>
            <Icon name="close" />
            {t("common.close")}
          </button>
        </div>
        {html !== null && (
          <iframe title={t(LABELS[part].title)} sandbox="allow-scripts allow-popups" srcDoc={html} referrerPolicy="no-referrer" className="min-h-0 w-full flex-1 bg-white" />
        )}
      </dialog>
    </>
  );
}
