"use client";

import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { reviewCard } from "@/lib/actions/pack";
import type { RevisionItem } from "@/lib/services/packs";
import { MathText } from "../Math";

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

  if (items.length === 0) return <p className="card muted">{t("nothingDue")}</p>;

  if (queue.length === 0) {
    const rows = Object.values(score);
    return (
      <div className="card space-y-3" data-revision-done>
        <p className="text-lg font-semibold">{t("finished")}</p>
        <ul className="space-y-1">
          {rows.map((row) => (
            <li key={row.label} className="flex justify-between gap-2" data-lecture-score={`${row.right}/${row.total}`}>
              <span className="truncate" dir="auto">{row.label}</span>
              <span className="shrink-0 tabular-nums">{t("lectureScore", { right: row.right, total: row.total, cards: row.cards })}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          {wrong.length > 0 && (
            <button type="button" className="btn btn-primary" onClick={() => { setQueue(wrong); setWrong([]); setScore({}); }}>
              {tp("retryWrong", { n: wrong.length })}
            </button>
          )}
          <Link href={`/courses/${courseId}`} className="btn">{t("back")}</Link>
        </div>
      </div>
    );
  }

  const item = queue[0];
  return (
    <div className="space-y-3" data-revision-item={item.kind} key={keyOf(item) + answered}>
      <p className="muted flex items-center justify-between gap-2">
        <span className="truncate" dir="auto">{item.lectureLabel}</span>
        <span className="shrink-0">{t("left", { n: queue.length })}</span>
      </p>
      {item.kind === "quiz" ? (
        <div className="card space-y-3">
          <p className="font-medium"><MathText text={item.item.question} /></p>
          <div className="space-y-2">
            {item.item.options.map((option, index) => {
              const done = chosen !== null;
              const right = done && index === item.item.answer;
              const picked = done && index === chosen;
              return (
                <button
                  key={index}
                  type="button"
                  disabled={done}
                  dir="auto"
                  data-option={index}
                  onClick={() => {
                    setChosen(index);
                    const correct = index === item.item.answer;
                    tally(item, (row) => { row.total += 1; if (correct) row.right += 1; });
                    if (!correct) setWrong((list) => [...list, item]);
                  }}
                  className={`flex min-h-12 w-full items-center rounded-xl border px-3 py-2 text-start ${right ? "border-ok bg-accent-soft" : picked ? "border-danger bg-danger-soft" : "border-line bg-surface"}`}
                >
                  <MathText text={option} />
                </button>
              );
            })}
          </div>
          {chosen !== null && (
            <div className="space-y-2 rounded-xl bg-bg p-3" role="status">
              <p className={`font-medium ${chosen === item.item.answer ? "text-ok" : "text-danger"}`}>{chosen === item.item.answer ? tp("correct") : tp("wrong")}</p>
              <p className="text-sm"><MathText text={item.item.explanation} /></p>
              <button type="button" className="btn btn-primary" onClick={() => next()}>{tp("next")}</button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <button
            type="button"
            dir="auto"
            onClick={() => setFlipped(!flipped)}
            className="flex min-h-44 w-full flex-col items-center justify-center gap-2 rounded-2xl border border-line bg-surface p-4 text-center"
          >
            <span className="text-lg" data-side={flipped ? "back" : "front"}><MathText text={flipped ? item.card.back : item.card.front} /></span>
            {!flipped && <span className="muted text-xs">{tp("flip")}</span>}
          </button>
          {flipped && (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn btn-danger" onClick={() => { void reviewCard(item.lectureId, item.card.id, "again"); next(true); }}>{tp("again")}</button>
              <button type="button" className="btn btn-primary" onClick={() => { void reviewCard(item.lectureId, item.card.id, "good"); tally(item, (row) => { row.cards += 1; }); next(); }}>{tp("gotIt")}</button>
            </div>
          )}
        </div>
      )}
      <Link href={`/courses/${courseId}`} className="btn btn-ghost w-full">{t("stop")}</Link>
    </div>
  );
}
