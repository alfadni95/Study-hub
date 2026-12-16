"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "../Icon";

const LABELS = {
  board: { open: "pack.openBoard", error: "pack.boardError" },
  mindmap: { open: "pack.openMindmap", error: "pack.mindmapError" },
  explainer: { open: "pack.openExplainer", error: "pack.explainerError" },
} as const;

/**
 * The interactive board, the mind map or the detailed explanation. It is untrusted generated HTML, so it only ever runs inside an iframe
 * with `sandbox="allow-scripts allow-popups"` (never allow-same-origin): it cannot read cookies
 * or touch the site. The HTML is fetched as text and handed over with `srcdoc`.
 */
export function BoardFrame({ lectureId, part = "board" }: { lectureId: string; part?: keyof typeof LABELS }) {
  const t = useTranslations();
  const [html, setHtml] = useState<string | null>(null);
  const [state, setState] = useState<"closed" | "loading" | "open" | "error">("closed");
  const frame = useRef<HTMLIFrameElement>(null);

  if (state !== "open" || html === null) {
    return (
      <div className="space-y-2">
        <button
          type="button"
          className="btn btn-primary"
          disabled={state === "loading"}
          onClick={async () => {
            setState("loading");
            const response = await fetch(`/api/packs/${lectureId}/${part}`).catch(() => null);
            if (!response?.ok) return setState("error");
            setHtml(await response.text());
            setState("open");
          }}
        >
          {state === "loading" ? t("common.loading") : t(LABELS[part].open)}
        </button>
        {state === "error" && <p role="alert" className="text-sm text-danger">{t(LABELS[part].error)}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <iframe
        ref={frame}
        title={t(`pack.${part}`)}
        sandbox="allow-scripts allow-popups"
        srcDoc={html}
        referrerPolicy="no-referrer"
        className={`${part === "explainer" ? "h-[85vh]" : "h-[70vh]"} w-full rounded-xl border border-line bg-white`}
      />
      <button type="button" className="btn" onClick={() => void frame.current?.requestFullscreen?.()}>
        <Icon name="fullscreen" className="size-4" />
        {t("lecture.fullscreen")}
      </button>
    </div>
  );
}
