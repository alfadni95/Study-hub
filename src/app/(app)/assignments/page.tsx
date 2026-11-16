import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DeadlineItem } from "@/components/DeadlineItem";
import { requireUser } from "@/lib/auth";
import { deadlineStatus } from "@/lib/dates";
import { db } from "@/lib/db";
import { listAssignments } from "@/lib/services/assignments";

const FILTERS = ["upcoming", "overdue", "done"] as const;
type Filter = (typeof FILTERS)[number];

export default async function AssignmentsPage({ searchParams }: PageProps<"/assignments">) {
  const user = await requireUser();
  const t = await getTranslations();
  const query = await searchParams;
  const filter: Filter = FILTERS.includes(query.show as Filter) ? (query.show as Filter) : "upcoming";
  const courseId = typeof query.course === "string" ? query.course : undefined;
  const now = new Date();

  const courses = await db.course.findMany({ where: { assignments: { some: {} } }, orderBy: { code: "asc" }, select: { id: true, code: true } });
  const all = await listAssignments(user, { courseId });
  const groups: Record<Filter, typeof all> = { upcoming: [], overdue: [], done: [] };
  for (const assignment of all) {
    const status = deadlineStatus(assignment.dueAt, now, assignment.isDone);
    groups[status === "soon" ? "upcoming" : status].push(assignment);
  }
  if (filter !== "upcoming") groups[filter].reverse(); // most recent first for past items
  const shown = groups[filter];
  const href = (show: Filter, course?: string) => {
    const params = new URLSearchParams({ show });
    if (course) params.set("course", course);
    return `/assignments?${params}`;
  };

  return (
    <>
      <h1 className="h1">{t("assign.title")}</h1>
      <nav className="flex flex-wrap gap-2" aria-label={t("assign.title")}>
        {FILTERS.map((item) => (
          <Link key={item} href={href(item, courseId)} aria-current={item === filter ? "page" : undefined} className={`chip min-h-11 px-4 ${item === filter ? "chip-on" : ""}`}>
            {t(`assign.${item}`)} <span className="tabular-nums">({groups[item].length})</span>
          </Link>
        ))}
      </nav>
      {courses.length > 1 && (
        <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" aria-label={t("nav.courses")}>
          <Link href={href(filter)} className={`chip shrink-0 ${!courseId ? "chip-on" : ""}`}>{t("assign.allCourses")}</Link>
          {courses.map((course) => (
            <Link key={course.id} href={href(filter, course.id)} dir="ltr" className={`chip shrink-0 ${courseId === course.id ? "chip-on" : ""}`}>
              {course.code}
            </Link>
          ))}
        </nav>
      )}
      {shown.length === 0 ? (
        <p className="card muted">{t("assign.none")}</p>
      ) : (
        <ul className="card divide-y divide-line p-0">
          {shown.map((assignment) => (
            <DeadlineItem key={assignment.id} assignment={assignment} now={now} />
          ))}
        </ul>
      )}
    </>
  );
}
