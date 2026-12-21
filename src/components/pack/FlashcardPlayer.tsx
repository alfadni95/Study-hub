"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { reviewCard } from "@/lib/actions/pack";
import type { Flashcard } from "@/lib/pack";
import { MathText } from "../Math";
import { ReportButton } from "./ReportButton";
import { SlideLink } from "./SlideLink";

const shuffled = <T,>(list: T[]) => {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

/**
 * Tap to flip, then "Again" or "Got it". Answers move the card between Leitner boxes on the
 * server, which decides when it is due next; "Again" also brings it back later in this session.
 */
export function FlashcardPlayer({ lectureId, cards, dueIds, documentId }: { lectureId: string; cards: Flashcard[]; dueIds: string[]; documentId: string | null }) {
  const t = useTranslations("pack");
  const [queue, setQueue] = useState<Flashcard[] | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [dueCount, setDueCount] = useState(dueIds.length);
  const due = cards.filter((card) => dueIds.includes(card.id));

  if (!queue || queue.length === 0) {
    const finished = queue !== null;
    return (
      <div className="space-y-2" data-due={finished ? 0 : dueCount}>
        <p className={finished || dueCount === 0 ? "text-ok" : "muted"}>{finished || dueCount === 0 ? t("allDone") : t("dueCount", { n: dueCount })}</p>
        <div className="flex flex-wrap gap-2">
          {!finished && dueCount > 0 && <button type="button" className="btn btn-primary" onClick={() => setQueue(due)}>{t("start")}</button>}
          <button type="button" className="btn" onClick={() => setQueue(shuffled(cards))}>{t("reviewAll", { n: cards.length })}</button>
        </div>
      </div>
    );
  }

  const card = queue[0];
  const answer = (kind: "again" | "good") => {
    void reviewCard(lectureId, card.id, kind);
    setFlipped(false);
    setQueue(kind === "again" ? [...queue.slice(1), card] : queue.slice(1));
    if (kind === "good") setDueCount((count) => Math.max(0, count - 1));
  };

  return (
    <div className="space-y-3" data-card={card.id}>
      <div className="flex items-center justify-between">
        <span className="muted">{t("cardsLeft", { n: queue.length })}</span>
        <button type="button" className="btn btn-ghost min-h-9 text-sm" onClick={() => { setFlipped(false); setQueue(shuffled(queue)); }}>{t("shuffle")}</button>
      </div>
      <button
        type="button"
        onClick={() => setFlipped(!flipped)}
        aria-live="polite"
        className={`flex min-h-56 w-full cursor-pointer flex-col items-center justify-center gap-3 p-6 text-center ${flipped ? "rounded-3xl bg-accent text-accent-fg" : "field"}`}
        dir="auto"
      >
        <span className="text-xl leading-relaxed font-semibold" data-side={flipped ? "back" : "front"}><MathText text={flipped ? card.back : card.front} /></span>
        {!flipped && <span className="text-sm">{t("flip")}</span>}
      </button>
      {flipped && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn" onClick={() => answer("again")}>{t("again")}</button>
            <button type="button" className="btn btn-primary" onClick={() => answer("good")}>{t("gotIt")}</button>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <SlideLink documentId={documentId} page={card.source.page} />
            <ReportButton lectureId={lectureId} part="FLASHCARD" itemId={card.id} />
          </div>
        </>
      )}
    </div>
  );
}
