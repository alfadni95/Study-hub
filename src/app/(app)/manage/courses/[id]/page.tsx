import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/ActionForm";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Icon } from "@/components/Icon";
import { PageTitle } from "@/components/PageTitle";
import { UploadField } from "@/components/UploadField";
import { addLink, deleteCourse, deleteResource, moveResource } from "@/lib/actions/manage";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { shortTitle } from "@/lib/lectureTitle";
import { isAdmin } from "@/lib/permissions";
import { canManage, listCourseFiles } from "@/lib/services/content";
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
  const files = await listCourseFiles(id);
  return (
    <div className="space-y-10">
      <div className="space-y-1">
        <PageTitle
          back="/manage"
          actions={<Link href={`/courses/${course.id}`} className="btn px-3">{t("manage.view")}</Link>}
        >
          <span className="font-sans">{course.code}</span>
        </PageTitle>
        <p><bdi>{course.title}</bdi></p>
      </div>

      <section className="space-y-3">
        <h2 className="h2">{t("course.lectures")}</h2>
        {course.lectures.length === 0 && <p className="muted">{t("course.noLectures")}</p>}
        {course.lectures.length > 0 && (
          <ul className="rows">
            {course.lectures.map((lecture) => (
              <li key={lecture.id}>
                <Link href={`/manage/lectures/${lecture.id}`} className="group flex min-h-14 items-center gap-3 py-2.5">
                  <span className="flex h-10 w-9 shrink-0 items-center justify-center rounded-lg bg-soft font-title font-bold">{lecture.number}</span>
                  <span className="min-w-0 flex-1 leading-snug underline-offset-4 group-hover:underline" data-lecture-title><bdi>{shortTitle(lecture.title, lecture.number)}</bdi></span>
                  {!lecture.published && <span className="badge bg-warn-soft text-warn">{t("common.draft")}</span>}
                  <Icon name="chevron" flip className="size-4 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section id="course-files" className="space-y-4">
        <h2 className="h2">{t("course.files")}</h2>
        <p className="muted text-sm">{t("manage.courseFilesHint")}</p>
        {files.some((f) => f.status === "PROCESSING") && <AutoRefresh seconds={4} />}
        {files.length > 0 && (
          <ul className="rows">
            {files.map((file, index) => (
              <li key={file.id} className="flex items-center gap-2 py-2" data-course-file={file.id}>
                <Icon name={file.kind === "LINK" ? "link" : "doc"} className="size-5 text-muted" />
                <span className="min-w-0 flex-1">
                  <span className="block leading-snug"><bdi>{file.label}</bdi></span>
                  {file.status === "PROCESSING" && <span className="muted">{t("common.loading")}</span>}
                  {file.status === "FAILED" && <span className="text-sm text-danger">{t("lecture.failed")}</span>}
                </span>
                <form action={moveResource} className="flex">
                  <input type="hidden" name="courseId" value={course.id} />
                  <input type="hidden" name="id" value={file.id} />
                  <button name="direction" value="up" disabled={index === 0} aria-label={t("common.up")} className="btn btn-ghost px-2">
                    <Icon name="up" className="size-4" />
                  </button>
                  <button name="direction" value="down" disabled={index === files.length - 1} aria-label={t("common.down")} className="btn btn-ghost px-2">
                    <Icon name="down" className="size-4" />
                  </button>
                </form>
                <form action={deleteResource}>
                  <input type="hidden" name="id" value={file.id} />
                  <ConfirmButton message={t("common.confirmDelete")} className="btn btn-ghost px-2 text-danger">
                    <Icon name="trash" className="size-4" />
                    <span className="sr-only">{t("common.delete")}</span>
                  </ConfirmButton>
                </form>
              </li>
            ))}
          </ul>
        )}
        <UploadField url={`/api/upload?courseId=${course.id}`} label={t("manage.courseFilesUpload")} accept=".pdf,.ppt,.pptx" maxMb={env.MAX_UPLOAD_MB} />
        <div>
          <h3 className="label">{t("manage.addLink")}</h3>
          <ActionForm action={addLink} resetOnSuccess>
            <input type="hidden" name="courseId" value={course.id} />
            <input name="label" required maxLength={200} placeholder={t("manage.linkLabel")} aria-label={t("manage.linkLabel")} dir="auto" className="input" />
            <input name="url" type="url" required placeholder="https://" aria-label={t("manage.linkUrl")} dir="ltr" className="input" />
            <SubmitButton className="btn">{t("common.add")}</SubmitButton>
          </ActionForm>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="h2">{t("manage.newLecture")}</h2>
        <LectureForm courseId={course.id} nextNumber={nextNumber} maxMb={env.MAX_UPLOAD_MB} />
      </section>

      <section className="space-y-4">
        <h2 className="h2">{t("course.assignments")}</h2>
        {assignments.length > 0 && (
          <ul className="rows">
            {assignments.map((assignment) => (
              <li key={assignment.id}>
                <Link href={`/manage/assignments/${assignment.id}`} className="group flex min-h-14 items-center gap-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block leading-snug underline-offset-4 group-hover:underline" data-assignment-title><bdi>{assignment.title}</bdi></span>
                    <span className="muted">{formatDateTime(assignment.dueAt, locale)}</span>
                  </span>
                  {!assignment.published && <span className="badge bg-warn-soft text-warn">{t("common.draft")}</span>}
                  <Icon name="chevron" flip className="size-4 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        <details className="fold">
          <summary className="font-semibold">{t("manage.newAssignment")}</summary>
          <div className="pt-2">
            <AssignmentForm courseId={course.id} lectures={course.lectures.map((l) => ({ id: l.id, number: l.number, title: l.title }))} />
          </div>
        </details>
      </section>

      <details className="fold border-y border-line">
        <summary className="h2">{t("manage.editCourse")}</summary>
        <div className="space-y-6 pt-2 pb-5">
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
    </div>
  );
}
