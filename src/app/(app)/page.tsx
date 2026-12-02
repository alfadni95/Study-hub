import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DeadlineItem } from "@/components/DeadlineItem";
import { Icon } from "@/components/Icon";
import { PushCard } from "@/components/PushCard";
import { requireUser } from "@/lib/auth";
import { clock } from "@/lib/clock";
import { homeData } from "@/lib/services/home";
import { vapidPublicKey } from "@/lib/services/push";

export default async function HomePage() {
  const user = await requireUser();
  const t = await getTranslations();
  const now = new Date();
  const [home, publicKey] = await Promise.all([homeData(user, now), vapidPublicKey()]);
  return (
    <>
      <h1 className="h1" dir="auto">{t("home.welcome", { name: user.name })}</h1>
      <PushCard publicKey={publicKey} variant="home" />

      {home.resume && (
        <section className="space-y-2">
          <h2 className="h2">{t("home.continue")}</h2>
          <Link
            href={`/lectures/${home.resume.lectureId}#${home.resume.kind === "VIDEO" ? "watch" : home.resume.kind === "AUDIO" ? "listen" : "slides"}`}
            className="card flex min-h-16 items-center gap-3 border-accent bg-accent-soft"
            data-resume={home.resume.kind}
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-accent-fg">
              <Icon name="play" className="size-5" flip />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium" dir="auto">{home.resume.lectureTitle}</span>
              <span className="muted">
                <span dir="ltr">{home.resume.courseCode}</span> · {t("course.lectureN", { n: home.resume.lectureNumber })} ·{" "}
                {home.resume.page !== null ? t("home.page", { page: home.resume.page }) : <span dir="ltr">{clock(home.resume.position ?? 0)}</span>}
              </span>
            </span>
            <Icon name="chevron" flip className="size-4 text-muted" />
          </Link>
          {home.resume.position !== null && home.resume.duration ? (
            <div className="h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
              <div className="h-full bg-accent" style={{ width: `${Math.min(100, (home.resume.position / home.resume.duration) * 100)}%` }} />
            </div>
          ) : null}
        </section>
      )}

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="h2">{t("home.deadlines")}</h2>
          <Link href="/assignments" className="text-sm text-accent">{t("home.allAssignments")}</Link>
        </div>
        {home.deadlines.length === 0 ? (
          <p className="card muted">{t("home.noDeadlines")}</p>
        ) : (
          <ul className="card divide-y divide-line p-0">
            {home.deadlines.map((assignment) => (
              <DeadlineItem key={assignment.id} assignment={assignment} now={now} compact />
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="h2">{home.hasChosenCourses ? t("home.myCourses") : t("course.allCourses")}</h2>
        <div className="flex flex-wrap gap-2">
          {home.courses.map((course) => (
            <Link key={course.id} href={`/courses/${course.id}`} className="chip min-h-11 max-w-full px-4">
              <span className="font-medium text-accent" dir="ltr">{course.code}</span>
              <span className="truncate" dir="auto">{course.title}</span>
            </Link>
          ))}
          <Link href="/courses" className="chip min-h-11 border-dashed px-4 text-muted">
            <Icon name="plus" className="size-4" />
            {t("home.chooseCourses")}
          </Link>
        </div>
      </section>
      <section className="space-y-2">
        <h2 className="h2">{t("home.newThisWeek")}</h2>
        {home.newLectures.length === 0 ? (
          <p className="card muted">{t("home.nothingNew")}</p>
        ) : (
          <ul className="card divide-y divide-line p-0">
            {home.newLectures.map((lecture) => (
              <li key={lecture.id}>
                <Link href={`/lectures/${lecture.id}`} className="flex min-h-14 items-center gap-3 px-4">
                  <span className="badge shrink-0" dir="ltr">{lecture.course.code}</span>
                  <span className="min-w-0 flex-1 truncate" dir="auto">
                    {t("course.lectureN", { n: lecture.number })} · {lecture.title}
                  </span>
                  {lecture.packStatus === "READY" && <span className="text-warn" title={t("pack.statusReady")}>✦</span>}
                  <Icon name="chevron" flip className="size-4 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

    </>
  );
}
