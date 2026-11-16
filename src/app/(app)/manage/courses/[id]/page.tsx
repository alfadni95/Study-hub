import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ConfirmButton } from "@/components/ActionForm";
import { Icon } from "@/components/Icon";
import { PageTitle } from "@/components/PageTitle";
import { deleteCourse } from "@/lib/actions/manage";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { isAdmin } from "@/lib/permissions";
import { canManage } from "@/lib/services/content";
import { CourseForm } from "../../CourseForm";
import { AssignmentForm } from "../../AssignmentForm";
import { LectureForm } from "../../LectureForm";
import { formatDateTime } from "@/lib/dates";
import { getLocale } from "next-intl/server";

export default async function ManageCoursePage({ params }: PageProps<"/manage/courses/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  const course = await db.course.findUnique({
    where: { id },
    include: { instructors: true, lectures: { orderBy: [{ number: "asc" }, { createdAt: "asc" }] } },
  });
  if (!course || !(await canManage(user, id))) notFound();
  const t = await getTranslations();
  const admin = isAdmin(user);
  const instructors = admin
    ? await db.user.findMany({ where: { role: "INSTRUCTOR", active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })
    : undefined;
  const assignments = await db.assignment.findMany({ where: { courseId: id }, orderBy: { dueAt: "asc" } });
  const locale = await getLocale();
  const nextNumber = Math.max(0, ...course.lectures.map((l) => l.number)) + 1;
  return (
    <>
      <PageTitle
        back="/manage"
        actions={<Link href={`/courses/${course.id}`} className="btn btn-ghost px-3">{t("manage.view")}</Link>}
      >
        {course.code}
      </PageTitle>

      <section className="space-y-2">
        <h2 className="h2">{t("course.lectures")}</h2>
        {course.lectures.length === 0 && <p className="card muted">{t("course.noLectures")}</p>}
        {course.lectures.length > 0 && (
          <ul className="card divide-y divide-line p-0">
            {course.lectures.map((lecture) => (
              <li key={lecture.id}>
                <Link href={`/manage/lectures/${lecture.id}`} className="flex min-h-14 items-center gap-3 px-4">
                  <span className="w-6 shrink-0 text-center text-muted">{lecture.number}</span>
                  <span className="min-w-0 flex-1 truncate" dir="auto">{lecture.title}</span>
                  {!lecture.published && <span className="badge bg-warn-soft text-warn">{t("common.draft")}</span>}
                  <Icon name="chevron" flip className="size-4 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card space-y-3">
        <h2 className="h2">{t("manage.newLecture")}</h2>
        <LectureForm courseId={course.id} nextNumber={nextNumber} maxMb={env.MAX_UPLOAD_MB} />
      </section>

      <section className="space-y-2">
        <h2 className="h2">{t("course.assignments")}</h2>
        {assignments.length > 0 && (
          <ul className="card divide-y divide-line p-0">
            {assignments.map((assignment) => (
              <li key={assignment.id}>
                <Link href={`/manage/assignments/${assignment.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate" dir="auto">{assignment.title}</span>
                    <span className="muted">{formatDateTime(assignment.dueAt, locale)}</span>
                  </span>
                  {!assignment.published && <span className="badge bg-warn-soft text-warn">{t("common.draft")}</span>}
                  <Icon name="chevron" flip className="size-4 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        <details className="card">
          <summary className="h2 cursor-pointer">{t("manage.newAssignment")}</summary>
          <div className="mt-3">
            <AssignmentForm courseId={course.id} lectures={course.lectures.map((l) => ({ id: l.id, number: l.number, title: l.title }))} />
          </div>
        </details>
      </section>

      <details className="card">
        <summary className="h2 cursor-pointer">{t("manage.editCourse")}</summary>
        <div className="mt-3 space-y-4">
          <CourseForm course={course} instructors={instructors} selected={course.instructors.map((i) => i.userId)} />
          {admin && (
            <form action={deleteCourse}>
              <input type="hidden" name="id" value={course.id} />
              <ConfirmButton message={t("common.confirmDelete")}>
                <Icon name="trash" className="size-4" />
                {t("common.delete")}
              </ConfirmButton>
            </form>
          )}
        </div>
      </details>
    </>
  );
}
