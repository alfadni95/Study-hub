import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Icon } from "@/components/Icon";
import { requireUser } from "@/lib/auth";
import { isAdmin, isStaff } from "@/lib/permissions";
import { manageableCourses } from "@/lib/services/content";
import { listReports } from "@/lib/services/packs";
import { CourseForm } from "./CourseForm";

export default async function ManagePage() {
  const user = await requireUser();
  if (!isStaff(user)) notFound();
  const t = await getTranslations();
  const courses = await manageableCourses(user);
  const openReports = (await listReports(user, "OPEN")).length;
  return (
    <>
      <h1 className="h1">{t("manage.title")}</h1>
      {courses.length === 0 && <p className="card muted">{t("course.noCourses")}</p>}
      <ul className="card divide-y divide-line p-0">
        {courses.map((course) => (
          <li key={course.id}>
            <Link href={`/manage/courses/${course.id}`} className="flex min-h-14 items-center gap-3 px-4">
              <span className="badge" dir="ltr">{course.code}</span>
              <span className="min-w-0 flex-1 truncate" dir="auto">{course.title}</span>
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
        <section className="card space-y-3">
          <h2 className="h2">{t("manage.newCourse")}</h2>
          <CourseForm />
        </section>
      )}
    </>
  );
}
