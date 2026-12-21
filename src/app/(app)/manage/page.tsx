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
    <>
      <h1 className="h1">{t("manage.title")}</h1>
      {courses.length === 0 && <p className="card muted">{t("course.noCourses")}</p>}
      <ul className="card divide-y divide-line p-0">
        {courses.map((course) => (
          <li key={course.id}>
            <Link href={`/manage/courses/${course.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2">
              <CourseTag courseId={course.id} code={course.code} className="min-w-14" />
              <span className="min-w-0 flex-1 leading-snug"><bdi>{course.title}</bdi></span>
              <Icon name="chevron" flip className="size-4 text-muted" />
            </Link>
          </li>
        ))}
      </ul>
      <Link href="/manage/reports" className="card flex min-h-14 items-center justify-between">
        <span>{t("admin.reports")} ({openReports})</span>
        <Icon name="chevron" flip className="size-4 text-muted" />
      </Link>
      {isAdmin(user) && (
        // On phones the tab bar has one place for both; wide screens list the admin pages in the rail.
        <Link href="/admin" className="card flex min-h-14 items-center justify-between lg:hidden">
          <span>{t("nav.admin")}</span>
          <Icon name="chevron" flip className="size-4 text-muted" />
        </Link>
      )}
      {isAdmin(user) && (
        <section className="card space-y-3">
          <h2 className="h2">{t("manage.newCourse")}</h2>
          <CourseForm />
        </section>
      )}
    </>
  );
}
