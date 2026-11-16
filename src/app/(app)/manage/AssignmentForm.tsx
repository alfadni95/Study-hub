"use client";

import { useTranslations } from "next-intl";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { saveAssignment } from "@/lib/actions/manage";

type Fields = { id: string; title: string; description: string | null; dueAt: string; submitUrl: string | null; lectureId: string | null; published: boolean };

export function AssignmentForm({ courseId, lectures, assignment }: { courseId: string; lectures: { id: string; number: number; title: string }[]; assignment?: Fields }) {
  const t = useTranslations();
  const key = assignment?.id ?? "new";
  return (
    <ActionForm action={saveAssignment} showSaved>
      <input type="hidden" name="courseId" value={courseId} />
      {assignment && <input type="hidden" name="id" value={assignment.id} />}
      <div>
        <label className="label" htmlFor={`a-title-${key}`}>{t("manage.assignmentTitle")}</label>
        <input id={`a-title-${key}`} name="title" defaultValue={assignment?.title} required maxLength={200} dir="auto" className="input" />
      </div>
      <div>
        <label className="label" htmlFor={`a-due-${key}`}>{t("manage.dueAt")}</label>
        <input id={`a-due-${key}`} name="dueAt" type="datetime-local" defaultValue={assignment?.dueAt} required dir="ltr" className="input" />
      </div>
      <div>
        <label className="label" htmlFor={`a-desc-${key}`}>{t("manage.description")} ({t("common.optional")})</label>
        <textarea id={`a-desc-${key}`} name="description" defaultValue={assignment?.description ?? ""} rows={3} maxLength={5000} dir="auto" className="input" />
      </div>
      <div>
        <label className="label" htmlFor={`a-url-${key}`}>{t("manage.submitUrl")} ({t("common.optional")})</label>
        <input id={`a-url-${key}`} name="submitUrl" type="url" defaultValue={assignment?.submitUrl ?? ""} placeholder="https://" dir="ltr" className="input" />
      </div>
      {lectures.length > 0 && (
        <div>
          <label className="label" htmlFor={`a-lecture-${key}`}>{t("manage.relatedLecture")} ({t("common.optional")})</label>
          <select id={`a-lecture-${key}`} name="lectureId" defaultValue={assignment?.lectureId ?? ""} className="input">
            <option value="">{t("manage.noLecture")}</option>
            {lectures.map((lecture) => (
              <option key={lecture.id} value={lecture.id}>{lecture.number} · {lecture.title}</option>
            ))}
          </select>
        </div>
      )}
      <label className="flex min-h-11 cursor-pointer items-center gap-2">
        <input type="checkbox" name="published" defaultChecked={assignment?.published ?? true} className="size-5" />
        {t("manage.publishNow")}
      </label>
      <SubmitButton>{assignment ? t("common.save") : t("common.create")}</SubmitButton>
    </ActionForm>
  );
}
