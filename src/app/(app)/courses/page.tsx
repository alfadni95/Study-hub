import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Icon } from "@/components/Icon";
import { toggleMyCourse } from "@/lib/actions/manage";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";

export default async function CoursesPage() {
  const user = await requireUser();
  const t = await getTranslations();
  const courses = await db.course.findMany({
    orderBy: [{ position: "asc" }, { code: "asc" }],
    include: { members: { where: { userId: user.id } }, _count: { select: { lectures: { where: { published: true } } } } },
  });
  return (
    <>
      <h1 className="h1">{t("course.allCourses")}</h1>
      <p className="muted">{t("settings.myCoursesHint")}</p>
      {courses.length === 0 && <p className="card muted">{t("course.noCourses")}</p>}
      <ul className="space-y-2">
        {courses.map((course) => (
          <li key={course.id} className="card flex items-center gap-2 p-0">
            <Link href={`/courses/${course.id}`} className="flex min-h-16 min-w-0 flex-1 items-center gap-3 p-4">
              <span className="badge shrink-0" dir="ltr">{course.code}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium" dir="auto">{course.title}</span>
                <span className="muted">{t("course.lectures")}: {course._count.lectures}</span>
              </span>
            </Link>
            <form action={toggleMyCourse} className="pe-3">
              <input type="hidden" name="courseId" value={course.id} />
              <button
                type="submit"
                aria-pressed={course.members.length > 0}
                title={course.members.length ? t("course.inMyCourses") : t("course.addToMyCourses")}
                aria-label={course.members.length ? t("course.inMyCourses") : t("course.addToMyCourses")}
                className={`chip min-h-11 ${course.members.length ? "chip-on" : ""}`}
              >
                <Icon name={course.members.length ? "check" : "plus"} className="size-4" />
              </button>
            </form>
          </li>
        ))}
      </ul>
    </>
  );
}
