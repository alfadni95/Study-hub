import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DeadlineItem } from "@/components/DeadlineItem";
import { groupByDue } from "@/lib/assignmentGroups";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { type AssignmentView, listAssignments } from "@/lib/services/assignments";
import { courseChannels } from "@/lib/services/courseCards";

const PENDING = ["overdue", "week", "later"] as const;
/** Older overdue assignments fold away, so they do not push this week's down the page. */
const OVERDUE_OPEN = 3;

export default async function AssignmentsPage({ searchParams }: PageProps<"/assignments">) {
  const user = await requireUser();
  const t = await getTranslations();
  const query = await searchParams;
  const show = query.show === "done" ? "done" : "pending";
  const courseId = typeof query.course === "string" ? query.course : undefined;
  const now = new Date();

  const [courses, channels, all] = await Promise.all([
    db.course.findMany({ where: { assignments: { some: {} } }, orderBy: { code: "asc" }, select: { id: true, code: true } }),
    courseChannels(),
    listAssignments(user, { courseId }),
  ]);
  const groups = groupByDue(all, now);
  const counts = { pending: PENDING.reduce((sum, group) => sum + groups[group].length, 0), done: groups.done.length };
  const href = (view: "pending" | "done", course?: string) => {
    const params = new URLSearchParams({ ...(view === "done" ? { show: "done" } : {}), ...(course ? { course } : {}) });
    return params.size > 0 ? `/assignments?${params}` : "/assignments";
  };
  const list = (items: AssignmentView[]) => (
    <ul className="rows">
      {items.map((assignment) => (
        <DeadlineItem key={assignment.id} assignment={assignment} now={now} />
      ))}
    </ul>
  );

  return (
    <>
      <h1 className="h1">{t("assign.title")}</h1>
      <nav className="flex flex-wrap gap-2" aria-label={t("assign.title")}>
        {(["pending", "done"] as const).map((view) => (
          <Link key={view} href={href(view, courseId)} aria-current={view === show ? "page" : undefined} className={`chip min-h-11 px-4 ${view === show ? "chip-on" : ""}`}>
            {t(`assign.${view}`)} <span className="tabular-nums">({counts[view]})</span>
          </Link>
        ))}
      </nav>
      {courses.length > 1 && (
        <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" aria-label={t("nav.courses")}>
          <Link href={href(show)} aria-current={!courseId ? "true" : undefined} className={`chip min-h-11 shrink-0 px-4 ${!courseId ? "chip-on" : ""}`}>{t("assign.allCourses")}</Link>
          {courses.map((course) => (
            <Link key={course.id} href={href(show, course.id)} aria-current={courseId === course.id ? "true" : undefined} className={`chip min-h-11 shrink-0 gap-2 px-4 ${courseId === course.id ? "chip-on" : ""}`}>
              <span className="size-3 rounded-[4px] bg-ch" data-ch={channels[course.id]} aria-hidden="true" />
              <bdi>{course.code}</bdi>
            </Link>
          ))}
        </nav>
      )}
      {counts[show] === 0 && <p className="muted py-4">{t("assign.none")}</p>}
      {show === "done"
        ? groups.done.length > 0 && list(groups.done)
        : PENDING.filter((group) => groups[group].length > 0).map((group) => {
            const open = group === "overdue" ? OVERDUE_OPEN : groups[group].length;
            const folded = groups[group].slice(open);
            return (
              <section key={group} className="space-y-3 pt-3" data-group={group}>
                <h2 className={`h2 ${group === "overdue" ? "text-danger" : ""}`}>{t(`assign.${group}`)}</h2>
                {list(groups[group].slice(0, open))}
                {folded.length > 0 && (
                  <details>
                    <summary className="flex min-h-11 cursor-pointer items-center text-sm underline underline-offset-4">{t("assign.olderOverdue", { n: folded.length })}</summary>
                    {list(folded)}
                  </details>
                )}
              </section>
            );
          })}
    </>
  );
}
