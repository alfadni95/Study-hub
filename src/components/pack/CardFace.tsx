"use client";

import { useTranslations } from "next-intl";
import { MathText } from "../Math";

/** One flashcard: its front on the course's colour, its back on ink. Tapping turns it over. */
export function CardFace({ card, flipped, onFlip }: { card: { front: string; back: string }; flipped: boolean; onFlip: () => void }) {
  const t = useTranslations("pack");
  return (
    <button
      type="button"
      onClick={onFlip}
      aria-live="polite"
      className={`flex min-h-56 w-full cursor-pointer flex-col items-center justify-center gap-3 p-6 text-center ${flipped ? "rounded-3xl bg-accent text-accent-fg" : "field"}`}
      dir="auto"
    >
      <span className="text-xl leading-relaxed font-semibold" data-side={flipped ? "back" : "front"}><MathText text={flipped ? card.back : card.front} /></span>
      {!flipped && <span className="text-sm">{t("flip")}</span>}
    </button>
  );
}
