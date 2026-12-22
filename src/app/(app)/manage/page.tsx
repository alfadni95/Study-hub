import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CourseTag } from "@/components/CourseTag";
import { Icon } from "@/components/Icon";
import { requireUser } from "@/lib/auth";
import { isAdmin, isStaff } from "@/lib/permissions";
import { manageableCourses } from "@/lib/services/content";
import { countReports } from "@/lib/services/packs";
import { CourseForm } from "./CourseForm";

export default async function ManagePage() {
  const user = await requireUser();
  if (!isStaff(user)) notFound();
  const t = await getTranslations();
  const courses = await manageableCourses(user);
  const openReports = await countReports(user, "OPEN");
  return (
    <div className="space-y-8">
      <h1 className="h1">{t("manage.title")}</h1>
      {courses.length === 0 && <p className="muted">{t("course.noCourses")}</p>}
      <ul className="rows">
        {courses.map((course) => (
          <li key={course.id}>
            <Link href={`/manage/courses/${course.id}`} className="group flex min-h-16 items-center gap-3 py-3">
              <CourseTag courseId={course.id} code={course.code} className="min-w-14" />
              <span className="min-w-0 flex-1 leading-snug font-medium underline-offset-4 group-hover:underline"><bdi>{course.title}</bdi></span>
              <Icon name="chevron" flip className="size-4 text-muted" />
            </Link>
          </li>
        ))}
      </ul>
      <div className="rows">
        <Link href="/manage/reports" className="flex min-h-14 items-center justify-between gap-3">
          <span>{t("admin.reports")} <span className="tabular-nums">({openReports})</span></span>
          <Icon name="chevron" flip className="size-4 text-muted" />
        </Link>
        {isAdmin(user) && (
          // On phones the tab bar has one place for both; wide screens list the admin pages in the rail.
          <Link href="/admin" className="flex min-h-14 items-center justify-between gap-3 lg:hidden">
            <span>{t("nav.admin")}</span>
            <Icon name="chevron" flip className="size-4 text-muted" />
          </Link>
        )}
      </div>
      {isAdmin(user) && (
        <section className="space-y-4">
          <h2 className="h2">{t("manage.newCourse")}</h2>
          <CourseForm />
        </section>
      )}
    </div>
  );
}
