"use client";

import { useTranslations } from "next-intl";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { saveCourse } from "@/lib/actions/manage";

type Person = { id: string; name: string };

export function CourseForm({
  course,
  instructors,
  selected = [],
}: {
  course?: { id: string; code: string; title: string; description: string | null };
  /** Passed only to admins: the list of instructor accounts to choose from. */
  instructors?: Person[];
  selected?: string[];
}) {
  const t = useTranslations();
  return (
    <ActionForm action={saveCourse} showSaved>
      {course && <input type="hidden" name="id" value={course.id} />}
      <div className="grid grid-cols-[7rem_1fr] items-end gap-2">
        <div>
          <label className="label" htmlFor="code">{t("manage.code")}</label>
          <input id="code" name="code" defaultValue={course?.code} required maxLength={20} dir="ltr" className="input" />
        </div>
        <div>
          <label className="label" htmlFor="title">{t("manage.courseTitle")}</label>
          <input id="title" name="title" defaultValue={course?.title} required maxLength={200} dir="auto" className="input" />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="description">{t("manage.description")} ({t("common.optional")})</label>
        <textarea id="description" name="description" defaultValue={course?.description ?? ""} rows={2} maxLength={2000} dir="auto" className="input" />
      </div>
      {instructors && (
        <fieldset>
          <input type="hidden" name="instructorsShown" value="1" />
          <legend className="label">{t("manage.instructors")}</legend>
          {instructors.length === 0 && <p className="muted">{t("common.none")}</p>}
          <div className="flex flex-wrap gap-2">
            {instructors.map((person) => (
              <label key={person.id} className="chip min-h-11 cursor-pointer gap-2">
                <input type="checkbox" name="instructors" value={person.id} defaultChecked={selected.includes(person.id)} />
                <span dir="auto">{person.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <SubmitButton>{course ? t("common.save") : t("common.create")}</SubmitButton>
    </ActionForm>
  );
}
