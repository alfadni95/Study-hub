import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { donePath, signalPath, signalPoints, signalY } from "@/lib/signal";

type Lecture = { id: string; number: number; title: string; done: boolean };

/** More points than this are too close together to number or to tap; many more, to draw at all. */
const NUMBERED = 8;
const DRAWN = 24;

/**
 * A course's signal with a point per lecture: filled when done, white for the next one. With `links`
 * each point opens its lecture; otherwise it is a picture of progress that is also written in words.
 */
export async function Signal({ channel, lectures, links = false, className = "" }: { channel: number; lectures: Lecture[]; links?: boolean; className?: string }) {
  const t = await getTranslations();
  const xs = signalPoints(lectures.length);
  const next = lectures.findIndex((lecture) => !lecture.done);
  const numbered = links && lectures.length <= NUMBERED;
  const solid = donePath(channel, lectures.map((lecture) => lecture.done));
  const state = (i: number) => (lectures[i].done ? "done" : i === next ? "next" : "ahead");
  const place = (i: number) => ({ insetInlineStart: `${xs[i] * 100}%`, top: `${signalY(channel, xs[i])}%` });
  const point = "absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-3 border-fg rtl:translate-x-1/2";
  const fill = { done: "bg-fg text-ch", next: "bg-white", ahead: "bg-ch" };
  return (
    <div className={`relative ${className}`} aria-hidden={numbered ? undefined : true} data-signal={lectures.filter((lecture) => lecture.done).length}>
      <svg viewBox="0 0 600 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible stroke-fg rtl:-scale-x-100" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={signalPath(channel, 0, 1)} strokeWidth="2" vectorEffect="non-scaling-stroke" className="opacity-25" />
        {solid && <path d={solid} strokeWidth="3" vectorEffect="non-scaling-stroke" className="motion-safe:animate-draw" />}
      </svg>
      {lectures.length <= DRAWN &&
        lectures.map((lecture, i) =>
          numbered ? (
            <Link
              key={lecture.id}
              href={`/lectures/${lecture.id}`}
              style={place(i)}
              data-point={state(i)}
              aria-label={`${t("course.lectureN", { n: lecture.number })}: ${lecture.title}${lecture.done ? ` (${t("common.done")})` : ""}`}
              className={`${point} ${fill[state(i)]} font-title text-sm font-semibold before:absolute before:-inset-2 ${state(i) === "next" ? "size-10.5" : "size-8.5"}`}
            >
              {lecture.number}
            </Link>
          ) : (
            <span key={lecture.id} style={place(i)} data-point={state(i)} className={`${point} ${fill[state(i)]} ${state(i) === "next" ? "size-5.5" : "size-3.5"}`} />
          ),
        )}
    </div>
  );
}
