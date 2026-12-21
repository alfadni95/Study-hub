"use client";

import { type KeyboardEvent, type MouseEvent, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import { onPostsSeen, onReveal } from "./studyBus";

/** The lecture's own material, its explanation, its practice, and the talk about it. */
export type TabKey = "lecture" | "learn" | "train" | "talk";
export type LectureTab = { key: TabKey; label: string; content: ReactNode; /** New posts. */ unread?: number };

/** Where each part of the page is, so that a link to it (#quiz) opens its tab. */
const PLACE: Record<string, TabKey> = {
  watch: "lecture", listen: "lecture", slides: "lecture", links: "lecture",
  "pack-overview": "learn", explainer: "learn", board: "learn", mindmap: "learn", infographic: "learn", "general-summary": "learn",
  quiz: "train", flashcards: "train", homework: "train",
  notes: "talk", discussion: "talk",
};

// The address decides which tab is open (#train, or the #quiz inside it), so a reload, Back and old
// links need nothing more. pushState and replaceState send no event of their own.
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  window.addEventListener("hashchange", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
    window.removeEventListener("hashchange", listener);
  };
}
function goTo(part: string, how: "pushState" | "replaceState") {
  window.history[how](null, "", `#${part}`);
  listeners.forEach((listener) => listener());
}

const WIDE = "(min-width: 80rem)"; // Tailwind's xl
const subscribeWide = (listener: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};

const visible = (element: Element) => element.getClientRects().length > 0;

/**
 * The lecture page's tabs. A phone shows one at a time; a wide screen keeps the lecture itself (first
 * tab) beside the others. Every pane stays in the page, so a recording plays on and a quiz keeps its
 * place while another tab is open.
 */
export function LectureTabs({ channel, tabs }: { channel: number; tabs: LectureTab[] }) {
  const t = useTranslations();
  const root = useRef<HTMLDivElement>(null);
  const places = useRef<Partial<Record<TabKey, number>>>({});
  const part = useSyncExternalStore(subscribe, () => window.location.hash.slice(1), () => "");
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => false);
  const [seen, setSeen] = useState(false);

  const has = (key: string | undefined) => tabs.some((tab) => tab.key === key);
  const first = tabs[0].key;
  const open = [part, PLACE[part]].find(has) ?? first;
  const side = tabs.filter((tab) => tab.key !== "lecture");
  const columns = side.length < tabs.length;
  // On a wide screen the lecture is always open, so its first neighbour is the one beside it.
  const beside = open === "lecture" ? side[0]?.key : open;
  const current = wide && columns ? beside : open;
  const choices = wide && columns ? side : tabs;

  /** Where the strip starts to stick to the top. From there on a tab opens where it was left, or at its start. */
  const start = () => (root.current?.getBoundingClientRect().top ?? 0) + window.scrollY;
  const remember = () => {
    places.current[current as TabKey] = window.scrollY;
  };
  const select = (key: TabKey) => {
    if (key === current) return;
    const stuck = window.scrollY >= start() - 1;
    remember();
    flushSync(() => goTo(key, "replaceState"));
    if (stuck) window.scrollTo(0, Math.max(start(), places.current[key] ?? 0));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = choices.findIndex((tab) => tab.key === current);
    const forward = getComputedStyle(event.currentTarget).direction === "rtl" ? "ArrowLeft" : "ArrowRight";
    const to =
      event.key === "Home" ? 0
      : event.key === "End" ? choices.length - 1
      : event.key === "ArrowLeft" || event.key === "ArrowRight" ? (at + (event.key === forward ? 1 : -1) + choices.length) % choices.length
      : -1;
    if (to < 0) return;
    event.preventDefault();
    select(choices[to].key);
    event.currentTarget.querySelector<HTMLElement>(`[data-tab=${choices[to].key}]`)?.focus();
  };

  // A link straight to a part of a tab that was not open: the browser could not scroll to it.
  useEffect(() => {
    const target = document.getElementById(window.location.hash.slice(1));
    const key = target?.closest<HTMLElement>("[data-pane]")?.dataset.pane;
    if (!target || !key || key === first) return;
    const frame = requestAnimationFrame(() => target.scrollIntoView());
    return () => cancelAnimationFrame(frame);
  }, [first]);

  // «انظر الشريحة 11» or «أضف ملاحظة»: open the tab it is in; Back returns to where the student was.
  const openFor = useRef<(element: Element) => void>(() => undefined);
  useEffect(() => {
    openFor.current = (element) => {
      const key = element.closest<HTMLElement>("[data-pane]")?.dataset.pane;
      if (!key || visible(element)) return;
      remember();
      flushSync(() => goTo(key, "pushState"));
    };
  });
  useEffect(() => onReveal((element) => openFor.current(element)), []);
  useEffect(() => onPostsSeen(() => setSeen(true)), []);

  return (
    <div
      ref={root}
      data-ch={channel}
      className={`min-h-[calc(100dvh-11rem)] ${columns ? "xl:grid xl:grid-cols-[minmax(0,8fr)_minmax(0,5fr)] xl:gap-x-10" : "max-w-3xl"}`}
    >
      {tabs.length > 1 && (
        <div
          role="tablist"
          aria-label={t("lecture.parts")}
          onKeyDown={onKeyDown}
          data-strip
          className={`sticky top-0 z-10 -mx-4 flex border-b border-line bg-bg px-4 lg:mx-0 lg:px-0 ${columns ? (side.length > 1 ? "xl:col-start-2 xl:row-start-1 xl:self-start" : "xl:hidden") : ""}`}
        >
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              id={`tab-${tab.key}`}
              aria-controls={`pane-${tab.key}`}
              aria-selected={tab.key === current}
              tabIndex={tab.key === current ? 0 : -1}
              data-tab={tab.key}
              data-open={tab.key === open ? "yes" : columns && tab.key === beside ? "wide" : undefined}
              onClick={() => select(tab.key)}
              className={`flex min-h-13 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 border-b-4 border-transparent px-1 pt-1 text-[0.9375rem] font-medium text-muted hover:text-fg data-[open=yes]:border-ch data-[open=yes]:font-semibold data-[open=yes]:text-fg xl:data-[open=wide]:border-ch xl:data-[open=wide]:font-semibold xl:data-[open=wide]:text-fg ${tab.key === "lecture" ? "xl:hidden" : ""}`}
            >
              {tab.label}
              {!seen && Boolean(tab.unread) && (
                <span className="min-w-5 rounded-full bg-danger px-1 text-center text-xs leading-5 font-semibold text-bg" data-new={tab.unread} title={t("discussion.unread", { n: tab.unread! })}>
                  {tab.unread}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      {tabs.map((tab) => (
        <div
          key={tab.key}
          id={`pane-${tab.key}`}
          data-pane={tab.key}
          {...(tabs.length > 1 ? { role: "tabpanel", "aria-labelledby": `tab-${tab.key}` } : {})}
          className={`${tab.key === open ? "" : columns && tab.key === beside ? "hidden xl:block" : "hidden"} ${
            tab.key === "lecture"
              ? // Its own scroll on a wide screen: turning to a slide never moves the question beside it.
                "space-y-5 pt-5 xl:sticky xl:top-4 xl:-m-1 xl:block xl:max-h-[calc(100dvh-2rem)] xl:self-start xl:overflow-y-auto xl:p-1 xl:[scrollbar-width:thin]"
              : `space-y-10 pt-6 ${columns ? `xl:col-start-2 xl:row-start-1 ${side.length > 1 ? "xl:pt-20" : "xl:pt-0"}` : ""}`
          }`}
        >
          {tab.content}
        </div>
      ))}
    </div>
  );
}

/** A link to a part of the lecture page from outside the tabs (the homework's deadline at the top). */
export function PartLink({ part, className, children }: { part: string; className?: string; children: ReactNode }) {
  const onClick = (event: MouseEvent) => {
    event.preventDefault();
    flushSync(() => goTo(part, "pushState"));
    document.getElementById(part)?.scrollIntoView();
  };
  return <a href={`#${part}`} onClick={onClick} className={className}>{children}</a>;
}
