"use client";

import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { reviewCard } from "@/lib/actions/pack";
import type { RevisionItem } from "@/lib/services/packs";
import { MathText } from "../Math";
import { CardFace } from "./CardFace";
import { QuizOptions } from "./QuizOptions";

type Score = Record<string, { label: string; right: number; total: number; cards: number }>;
const keyOf = (item: RevisionItem) => (item.kind === "quiz" ? `q:${item.lectureId}:${item.item.id}` : `c:${item.lectureId}:${item.card.id}`);

/**
 * A mixed revision session. Quiz answers are checked here and not saved as lecture attempts;
 * flashcard answers move the cards between Leitner boxes as usual. "Again" brings a card back later.
 */
export function RevisionPlayer({ items, courseId }: { items: RevisionItem[]; courseId: string }) {
  const t = useTranslations("revision");
  const tp = useTranslations("pack");
  const [queue, setQueue] = useState(items);
  const [total, setTotal] = useState(items.length);
  const [chosen, setChosen] = useState<number | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [score, setScore] = useState<Score>({});
  const [wrong, setWrong] = useState<RevisionItem[]>([]);
  const [answered, setAnswered] = useState(0);

  const tally = (item: RevisionItem, change: (row: Score[string]) => void) =>
    setScore((current) => {
      const row = { ...(current[item.lectureId] ?? { label: item.lectureLabel, right: 0, total: 0, cards: 0 }) };
      change(row);
      return { ...current, [item.lectureId]: row };
    });
  const next = (requeue = false) => {
    const [item, ...rest] = queue;
    setQueue(requeue ? [...rest, item] : rest);
    setChosen(null);
    setFlipped(false);
    setAnswered((n) => n + 1);
  };

  if (items.length === 0) {
    return (
      <div className="space-y-4">
        <p className="muted">{t("nothingDue")}</p>
        <Link href={`/courses/${courseId}`} className="btn">{t("back")}</Link>
      </div>
    );
  }

  if (queue.length === 0) {
    return (
      <div className="space-y-5" data-revision-done>
        <p className="font-title text-2xl font-bold" role="status">{t("finished")}</p>
        <ul className="rows">
          {Object.entries(score).map(([lectureId, row]) => (
            <li key={lectureId} className="flex items-baseline justify-between gap-4 py-3.5" data-lecture-score={`${row.right}/${row.total}`}>
              <span className="min-w-0 flex-1 leading-snug font-medium" data-lecture-title><bdi>{row.label}</bdi></span>
              <span className="shrink-0 tabular-nums">{t("lectureScore", { right: row.right, total: row.total, cards: row.cards })}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          {wrong.length > 0 && (
            <button type="button" className="btn btn-primary" onClick={() => { setQueue(wrong); setTotal(wrong.length); setWrong([]); setScore({}); }}>
              {tp("retryWrong", { n: wrong.length })}
            </button>
          )}
          <Link href={`/courses/${courseId}`} className="btn">{t("back")}</Link>
        </div>
      </div>
    );
  }

  const item = queue[0];
  const done = total - queue.length;
  return (
    <div className="space-y-4" data-revision-item={item.kind} key={keyOf(item) + answered}>
      <div className="space-y-2">
        <p className="muted flex items-start justify-between gap-4">
          <span className="min-w-0"><bdi>{item.lectureLabel}</bdi></span>
          <span className="shrink-0">{t("left", { n: queue.length })}</span>
        </p>
        <div className="h-1.5 overflow-hidden rounded-full bg-line" data-progress={`${done}/${total}`} aria-hidden="true">
          <div className="h-full rounded-full bg-ch" style={{ width: `${(done / total) * 100}%` }} />
        </div>
      </div>
      {item.kind === "quiz" ? (
        <>
          <p className="text-lg leading-relaxed font-medium" dir="auto"><MathText text={item.item.question} /></p>
          <QuizOptions
            options={item.item.options}
            answer={item.item.answer}
            chosen={chosen}
            onChoose={(index) => {
              setChosen(index);
              const correct = index === item.item.answer;
              tally(item, (row) => { row.total += 1; if (correct) row.right += 1; });
              if (!correct) setWrong((list) => [...list, item]);
            }}
          />
          {chosen !== null && (
            <div className="space-y-2 rounded-2xl bg-soft p-4" role="status">
              <p className={`h2 ${chosen === item.item.answer ? "text-ok" : "text-danger"}`}>{chosen === item.item.answer ? tp("correct") : tp("wrong")}</p>
              <p dir="auto"><MathText text={item.item.explanation} /></p>
              <button type="button" className="btn btn-primary" onClick={() => next()}>{tp("next")}</button>
            </div>
          )}
        </>
      ) : (
        <>
          <CardFace card={item.card} flipped={flipped} onFlip={() => setFlipped(!flipped)} />
          {flipped && (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn" data-again onClick={() => { void reviewCard(item.lectureId, item.card.id, "again"); next(true); }}>{tp("again")}</button>
              <button type="button" className="btn btn-primary" onClick={() => { void reviewCard(item.lectureId, item.card.id, "good"); tally(item, (row) => { row.cards += 1; }); next(); }}>{tp("gotIt")}</button>
            </div>
          )}
        </>
      )}
      <Link href={`/courses/${courseId}`} className="btn btn-ghost -ms-4">{t("stop")}</Link>
    </div>
  );
}
