"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { saveQuizAttempt } from "@/lib/actions/pack";
import type { QuizItem } from "@/lib/pack";
import { MathText } from "../Math";
import { ReportButton } from "./ReportButton";
import { SlideLink } from "./SlideLink";

type Round = { items: QuizItem[]; index: number; chosen: number | null; answers: Record<string, number> };

/** One question at a time, the explanation straight after answering, the score at the end, and "retry the ones I got wrong". */
export function QuizPlayer({ lectureId, items, documentId, last }: { lectureId: string; items: QuizItem[]; documentId: string | null; last: { score: number; total: number } | null }) {
  const t = useTranslations("pack");
  const [round, setRound] = useState<Round | null>(null);
  const [result, setResult] = useState<{ score: number; total: number; wrongIds: string[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const begin = (list: QuizItem[]) => {
    setResult(null);
    setRound({ items: list, index: 0, chosen: null, answers: {} });
  };

  if (result) {
    const wrong = items.filter((item) => result.wrongIds.includes(item.id));
    return (
      <div className="space-y-3" data-quiz-result={`${result.score}/${result.total}`}>
        <p className="text-lg font-semibold">{t("score", { score: result.score, total: result.total })}</p>
        <div className="flex flex-wrap gap-2">
          {wrong.length > 0 && <button type="button" className="btn btn-primary" onClick={() => begin(wrong)}>{t("retryWrong", { n: wrong.length })}</button>}
          <button type="button" className="btn" onClick={() => begin(items)}>{t("restart")}</button>
        </div>
      </div>
    );
  }
  if (!round) {
    return (
      <div className="space-y-2">
        {last && <p className="muted">{t("lastScore", last)}</p>}
        <button type="button" className="btn btn-primary" onClick={() => begin(items)}>{t("start")} ({items.length})</button>
      </div>
    );
  }

  const item = round.items[round.index];
  const answered = round.chosen !== null;
  const isLast = round.index === round.items.length - 1;
  const next = async () => {
    if (!isLast) return setRound({ ...round, index: round.index + 1, chosen: null });
    if (saving) return;
    // A full round is scored and saved by the server (it becomes "last time"); a retry of the
    // wrong ones is only counted here. If saving fails the local count is shown instead.
    const local = round.items.filter((q) => round.answers[q.id] !== q.answer).map((q) => q.id);
    const fullRound = round.items.length === items.length;
    setSaving(true);
    const saved = fullRound ? await saveQuizAttempt(lectureId, round.answers).catch(() => null) : null;
    setSaving(false);
    setResult(saved ?? { score: round.items.length - local.length, total: round.items.length, wrongIds: local });
    setRound(null);
  };

  return (
    <div className="space-y-3" data-question={item.id}>
      <p className="muted flex items-center justify-between">
        <span>{t("questionOf", { n: round.index + 1, total: round.items.length })}</span>
        <span className="badge bg-bg text-muted">{t(`difficulty.${item.difficulty}`)}</span>
      </p>
      <p className="font-medium"><MathText text={item.question} /></p>
      <div className="space-y-2">
        {item.options.map((option, index) => {
          const right = answered && index === item.answer;
          const picked = answered && index === round.chosen;
          return (
            <button
              key={index}
              type="button"
              disabled={answered}
              data-option={index}
              dir="auto"
              onClick={() => setRound({ ...round, chosen: index, answers: { ...round.answers, [item.id]: index } })}
              className={`flex min-h-12 w-full items-center rounded-xl border px-3 py-2 text-start ${
                right ? "border-ok bg-accent-soft" : picked ? "border-danger bg-danger-soft" : "border-line bg-surface"
              }`}
            >
              <MathText text={option} />
            </button>
          );
        })}
      </div>
      {answered && (
        <div className="space-y-2 rounded-xl bg-bg p-3" role="status">
          <p className={`font-medium ${round.chosen === item.answer ? "text-ok" : "text-danger"}`}>{round.chosen === item.answer ? t("correct") : t("wrong")}</p>
          <p className="text-sm"><MathText text={item.explanation} /></p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <SlideLink documentId={documentId} page={item.source.page} />
            <ReportButton lectureId={lectureId} part="QUIZ" itemId={item.id} />
          </div>
          <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void next()}>{isLast ? t("finish") : t("next")}</button>
        </div>
      )}
    </div>
  );
}
