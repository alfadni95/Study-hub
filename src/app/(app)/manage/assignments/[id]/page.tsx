import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ConfirmButton } from "@/components/ActionForm";
import { Icon } from "@/components/Icon";
import { PageTitle } from "@/components/PageTitle";
import { UploadField } from "@/components/UploadField";
import { deleteAssignment, deleteAttachment } from "@/lib/actions/manage";
import { requireUser } from "@/lib/auth";
import { toRiyadhLocalInput } from "@/lib/dates";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { assignmentForEdit } from "@/lib/services/assignments";
import { AssignmentForm } from "../../AssignmentForm";

export default async function ManageAssignmentPage({ params }: PageProps<"/manage/assignments/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  const assignment = await assignmentForEdit(user, id).catch(() => null);
  if (!assignment) notFound();
  const t = await getTranslations();
  const lectures = await db.lecture.findMany({
    where: { courseId: assignment.courseId },
    orderBy: { number: "asc" },
    select: { id: true, number: true, title: true },
  });
  return (
    <div className="space-y-10">
      <PageTitle back={`/manage/courses/${assignment.courseId}`}>{t("manage.editAssignment")}</PageTitle>
      <section className="space-y-4">
        <AssignmentForm
          courseId={assignment.courseId}
          lectures={lectures}
          assignment={{
            id: assignment.id,
            title: assignment.title,
            description: assignment.description,
            dueAt: toRiyadhLocalInput(assignment.dueAt),
            submitUrl: assignment.submitUrl,
            lectureId: assignment.lectureId,
            published: assignment.published,
          }}
        />
      </section>
      <section className="space-y-4">
        <h2 className="h2">{t("assign.attachments")}</h2>
        <ul className="rows empty:hidden">
          {assignment.attachments.map(({ file }) => (
            <li key={file.id} className="flex items-center gap-2 py-2">
              <Icon name="doc" className="size-5 text-muted" />
              <a href={`/api/files/${file.id}?download=1`} className="min-w-0 flex-1 leading-snug"><bdi>{file.originalName}</bdi></a>
              <form action={deleteAttachment}>
                <input type="hidden" name="assignmentId" value={assignment.id} />
                <input type="hidden" name="fileId" value={file.id} />
                <ConfirmButton message={t("common.confirmDelete")} className="btn btn-ghost px-2 text-danger">
                  <Icon name="trash" className="size-4" />
                  <span className="sr-only">{t("common.delete")}</span>
                </ConfirmButton>
              </form>
            </li>
          ))}
        </ul>
        <UploadField url={`/api/upload?assignmentId=${assignment.id}`} label={t("manage.attach")} accept=".pdf,.ppt,.pptx,.png,.jpg,.jpeg" maxMb={env.MAX_UPLOAD_MB} />
      </section>
      <form action={deleteAssignment} className="border-t border-line pt-6">
        <input type="hidden" name="id" value={assignment.id} />
        <ConfirmButton message={t("common.confirmDelete")}>
          <Icon name="trash" className="size-4" />
          {t("common.delete")}
        </ConfirmButton>
      </form>
    </div>
  );
}
