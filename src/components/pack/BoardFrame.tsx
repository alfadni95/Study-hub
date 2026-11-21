"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { withInPageLinks } from "@/lib/boardFrame";
import { Icon } from "../Icon";

/**
 * The interactive board. It is untrusted generated HTML, so it only ever runs inside an iframe
 * with `sandbox="allow-scripts allow-popups"` (never allow-same-origin): it cannot read cookies
 * or touch the site. The HTML is fetched as text and handed over with `srcdoc`.
 */
export function BoardFrame({ lectureId }: { lectureId: string }) {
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
            const response = await fetch(`/api/packs/${lectureId}/board`).catch(() => null);
            if (!response?.ok) return setState("error");
            setHtml(withInPageLinks(await response.text()));
            setState("open");
          }}
        >
          {state === "loading" ? t("common.loading") : t("pack.openBoard")}
        </button>
        {state === "error" && <p role="alert" className="text-sm text-danger">{t("pack.boardError")}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <iframe
        ref={frame}
        title={t("pack.board")}
        sandbox="allow-scripts allow-popups"
        srcDoc={html}
        referrerPolicy="no-referrer"
        className="h-[70vh] w-full rounded-xl border border-line bg-white"
      />
      <button type="button" className="btn" onClick={() => void frame.current?.requestFullscreen?.()}>
        <Icon name="fullscreen" className="size-4" />
        {t("lecture.fullscreen")}
      </button>
    </div>
  );
}
