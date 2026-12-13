"use client";

import { type ReactNode, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";

export type ContentLang = "ar" | "en";
type Version = { lang: ContentLang | null; content: ReactNode };

// The reader's choice, shared by every switch on the page and kept on this device. Storage can be
// missing or blocked (private mode, site data off): then the choice lasts until the page is left.
const KEY = "packLang";
const listeners = new Set<() => void>();
let chosen: ContentLang | null | undefined;

function readStored(): ContentLang | null {
  try {
    const value = window.localStorage.getItem(KEY);
    return value === "ar" || value === "en" ? value : null;
  } catch {
    return null;
  }
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const snapshot = () => (chosen === undefined ? (chosen = readStored()) : chosen);
const serverSnapshot = () => null;
function choose(lang: ContentLang) {
  chosen = lang;
  try {
    window.localStorage.setItem(KEY, lang);
  } catch {
    // Not remembered on this device; the page still switches.
  }
  listeners.forEach((listener) => listener());
}

const LABELS: Record<ContentLang, string> = { ar: "ع", en: "EN" };

/**
 * A study-pack card in one or two languages: its heading row (with a «ع | EN» switch when there are
 * two versions) and the version being read. Both versions are in the page; the other is hidden.
 */
export function LanguageSwitch({ heading, aside, versions, initial }: { heading: ReactNode; aside?: ReactNode; versions: Version[]; initial: ContentLang }) {
  const t = useTranslations();
  const stored = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const available = versions.map((version) => version.lang);
  const current = stored && available.includes(stored) ? stored : available.includes(initial) ? initial : versions[0]?.lang;
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        {heading}
        <div className="flex items-center gap-2">
          {versions.length > 1 && (
            <div role="group" aria-label={t("pack.switchLanguage")} className="inline-flex rounded-full border border-line p-0.5 text-xs" dir="ltr">
              {(["ar", "en"] as const).filter((lang) => available.includes(lang)).map((lang) =>
                lang ? (
                  <button
                    key={lang}
                    type="button"
                    data-lang={lang}
                    aria-pressed={current === lang}
                    onClick={() => choose(lang)}
                    className={`min-h-9 min-w-11 rounded-full px-3 font-semibold ${current === lang ? "bg-accent text-accent-fg" : "text-muted"}`}
                  >
                    {LABELS[lang]}
                  </button>
                ) : null,
              )}
            </div>
          )}
          {aside}
        </div>
      </div>
      {versions.map(({ lang, content }, index) => (
        <div
          key={lang ?? index}
          className="space-y-3"
          hidden={versions.length > 1 && lang !== current}
          {...(lang ? { "data-version": lang, lang, dir: lang === "ar" ? "rtl" : "ltr" } : {})}
        >
          {content}
        </div>
      ))}
    </>
  );
}
