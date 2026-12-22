import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { CourseTag } from "@/components/CourseTag";
import { CourseTile, TILES } from "@/components/CourseTile";
import { DeadlineItem } from "@/components/DeadlineItem";
import { Icon } from "@/components/Icon";
import { PushCard } from "@/components/PushCard";
import { Signal } from "@/components/Signal";
import { WEEK_DAYS } from "@/lib/assignmentGroups";
import { requireUser } from "@/lib/auth";
import { clock } from "@/lib/clock";
import { nextDays, riyadhDay } from "@/lib/dates";
import { shortTitle } from "@/lib/lectureTitle";
import { type CourseCard, courseCards, shownCourses } from "@/lib/services/courseCards";
import { homeData } from "@/lib/services/home";
import { vapidPublicKey } from "@/lib/services/push";

const ANCHOR: Record<string, string> = { VIDEO: "#watch", AUDIO: "#listen" };

export default async function HomePage() {
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const now = new Date();
  const [home, cards, publicKey] = await Promise.all([homeData(user, now), courseCards(user), vapidPublicKey()]);
  const courses = shownCourses(cards);

  // The large field: where the student left off, or the first lecture still to do.
  const { resume } = home;
  const fresh = resume ? null : courses.flatMap((course) => course.lectures.map((lecture) => ({ course, lecture }))).find(({ lecture }) => !lecture.done);
  const hero = resume
    ? {
        href: `/lectures/${resume.lectureId}${ANCHOR[resume.kind] ?? "#slides"}`,
        course: cards.find((course) => course.id === resume.courseId),
        number: resume.lectureNumber,
        title: resume.lectureTitle,
        label: t("home.continue"),
        button: t("home.continueButton"),
        place: resume.page !== null ? t("home.page", { page: resume.page }) : <bdi dir="ltr">{clock(resume.position ?? 0)}{resume.duration ? ` / ${clock(resume.duration)}` : ""}</bdi>,
      }
    : fresh
      ? { href: `/lectures/${fresh.lecture.id}`, course: fresh.course, number: fresh.lecture.number, title: fresh.lecture.title, label: t("home.start"), button: t("home.startButton"), place: null }
      : null;

  return (
    <div data-wide className="space-y-9 lg:space-y-11">
      <h1 className="sr-only">{t("home.welcome", { name: user.name })}</h1>
      <div className={`grid grid-cols-1 gap-9 lg:gap-8 ${hero?.course ? "xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]" : ""}`}>
        {hero?.course && (
          <Link href={hero.href} className="field flex flex-col p-5" data-ch={hero.course.channel} {...(resume ? { "data-resume": resume.kind } : { "data-start": "" })}>
            <span>{hero.label}</span>
            <span className="mt-1 font-title text-2xl leading-tight font-bold text-balance lg:text-4xl"><bdi>{shortTitle(hero.title, hero.number)}</bdi></span>
            <span className="mt-1.5">
              {t("course.lectureN", { n: hero.number })} · <bdi>{hero.course.title}</bdi>
            </span>
            <Signal channel={hero.course.channel} lectures={hero.course.lectures} className="mx-1 my-5 h-24 shrink-0 lg:h-36 lg:grow" />
            <span className="flex items-center justify-between gap-3">
              <span className="tabular-nums">{hero.place}</span>
              <span className="btn btn-primary min-w-32">{hero.button}</span>
            </span>
          </Link>
        )}

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="h2">{t("home.week")}</h2>
            <Link href="/assignments" className="flex min-h-11 items-center text-sm underline underline-offset-4">{t("home.allAssignments")}</Link>
          </div>
          <ol className="grid grid-cols-7 gap-1.5">
            {nextDays(now, WEEK_DAYS, locale).map((day, i) => {
              const due = home.week.filter((assignment) => riyadhDay(assignment.dueAt) === day.key);
              const dueCourses = [...new Map(due.map((assignment) => [assignment.courseId, assignment.course.code]))];
              return (
                <li key={day.key} data-day={day.key} aria-current={i === 0 ? "date" : undefined} className={`flex min-h-[5.75rem] min-w-0 flex-col items-center gap-0.5 rounded-xl bg-soft px-1 pt-2 pb-1.5 ${i === 0 ? "outline-2 outline-fg" : ""}`}>
                  <span className="text-xs text-muted">{day.weekday}</span>
                  <span className="font-title text-lg leading-7 font-semibold">{day.day}</span>
                  <span className="mt-auto flex w-full flex-col gap-0.5">
                    {dueCourses.slice(0, 2).map(([courseId, code]) => (
                      <CourseTag key={courseId} courseId={courseId} code={code} className="w-full px-0.5 text-xs leading-5" />
                    ))}
                    {dueCourses.length > 2 && <span className="text-center text-xs" dir="ltr">+{dueCourses.length - 2}</span>}
                  </span>
                </li>
              );
            })}
          </ol>
          {home.deadlines.length === 0 ? (
            <p className="muted py-2">{t("home.noDeadlines")}</p>
          ) : (
            <ul className="rows">
              {home.deadlines.map((assignment) => (
                <DeadlineItem key={assignment.id} assignment={assignment} now={now} compact />
              ))}
            </ul>
          )}
          {home.moreOverdue > 0 && (
            <Link href="/assignments" className="inline-flex min-h-11 items-center text-sm text-danger underline underline-offset-4" data-more-overdue>
              {t("home.moreOverdue", { n: home.moreOverdue })}
            </Link>
          )}
        </section>
      </div>

      <PushCard publicKey={publicKey} variant="home" />

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="h2">{home.hasChosenCourses ? t("home.myCourses") : t("course.allCourses")}</h2>
          <Link href="/courses" className="flex min-h-11 items-center text-sm underline underline-offset-4">{t("home.chooseCourses")}</Link>
        </div>
        {courses.length === 0 ? <p className="muted">{t("course.noCourses")}</p> : <ul className={TILES}>{courses.map((course: CourseCard) => <CourseTile key={course.id} course={course} />)}</ul>}
      </section>

      <section className="space-y-3">
        <h2 className="h2">{t("home.newThisWeek")}</h2>
        {home.newLectures.length === 0 ? (
          <p className="muted">{t("home.nothingNew")}</p>
        ) : (
          <ul className="rows">
            {home.newLectures.map((lecture) => (
              <li key={lecture.id}>
                <Link href={`/lectures/${lecture.id}`} className="group flex min-h-16 items-center gap-3 py-3">
                  <CourseTag courseId={lecture.courseId} code={lecture.course.code} className="min-w-14" />
                  <span className="min-w-0 flex-1">
                    <span className="block leading-snug font-medium underline-offset-4 group-hover:underline"><bdi>{shortTitle(lecture.title, lecture.number)}</bdi></span>
                    <span className="muted">{t("course.lectureN", { n: lecture.number })}</span>
                  </span>
                  {lecture.packStatus === "READY" && <span className="text-warn" title={t("pack.statusReady")}>✦</span>}
                  <Icon name="chevron" flip className="size-4 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
