import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { CourseCard } from "@/lib/services/courseCards";
import { Signal } from "./Signal";

/** A course on its colour, with its signal filled up to the student's progress. */
export async function CourseTile({ course, action }: { course: CourseCard; action?: React.ReactNode }) {
  const t = await getTranslations("course");
  const done = course.lectures.filter((lecture) => lecture.done).length;
  return (
    <li className="relative flex">
      <Link href={`/courses/${course.id}`} className="field flex min-h-52 w-full flex-col gap-1 p-4" data-ch={course.channel}>
        <span className={`text-xl font-semibold ${action ? "pe-11" : ""}`}><bdi>{course.code}</bdi></span>
        <span className="text-sm leading-snug font-medium"><bdi>{course.title}</bdi></span>
        <Signal channel={course.channel} lectures={course.lectures} className="mx-1 mt-auto mb-3 h-14 shrink-0" />
        <span className="text-sm">{course.lectures.length > 0 ? t("progress", { done, total: course.lectures.length }) : t("noLectures")}</span>
      </Link>
      {action && <div className="absolute end-1.5 top-1.5">{action}</div>}
    </li>
  );
}

/** Two tiles in a row on phones; on wide screens up to four, sharing the whole row. */
export const TILES = "grid grid-cols-2 gap-3 lg:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] lg:gap-4";
