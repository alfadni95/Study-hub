"use client";

import { Icon } from "../Icon";
import { MathText } from "../Math";

/** The answers to one question. After choosing, the right one and a wrong choice carry a mark as well as a colour. */
export function QuizOptions({ options, answer, chosen, onChoose }: { options: string[]; answer: number; chosen: number | null; onChoose: (index: number) => void }) {
  const answered = chosen !== null;
  return (
    <div className="space-y-2">
      {options.map((option, index) => {
        const right = answered && index === answer;
        const picked = answered && index === chosen;
        return (
          <button
            key={index}
            type="button"
            disabled={answered}
            data-option={index}
            dir="auto"
            onClick={() => onChoose(index)}
            className={`flex min-h-13 w-full items-center gap-3 rounded-xl border-[1.5px] px-4 py-2.5 text-start transition-colors ${
              right ? "border-ok bg-ok-soft" : picked ? "border-danger bg-danger-soft" : answered ? "border-line text-muted" : "cursor-pointer border-line-strong hover:border-fg hover:bg-soft"
            }`}
          >
            <span className="min-w-0 flex-1"><MathText text={option} /></span>
            {right && <Icon name="check" className="size-5 text-ok" />}
            {picked && !right && <Icon name="close" className="size-5 text-danger" />}
          </button>
        );
      })}
    </div>
  );
}
