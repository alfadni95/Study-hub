import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { countdown, deadlineStatus, formatDateTime } from "@/lib/dates";
import type { AssignmentView } from "@/lib/services/assignments";
import { AssignmentTick } from "./AssignmentTick";
import { CourseTag } from "./CourseTag";
import { Icon } from "./Icon";
import { MathText } from "./Math";

const TONE = { done: "text-muted", overdue: "text-danger", soon: "text-warn", upcoming: "" };

/** One assignment with its countdown and "done" tick. `compact` hides the details (Home); a course's own page needs no course tag. */
export async function DeadlineItem({ assignment, now, compact = false, editable = false, tag = true }: { assignment: AssignmentView; now: Date; compact?: boolean; editable?: boolean; tag?: boolean }) {
  const t = await getTranslations();
  const locale = await getLocale();
  const status = deadlineStatus(assignment.dueAt, now, assignment.isDone);
  return (
    <li id={`a-${assignment.id}`} className="flex scroll-mt-20 items-start gap-3 py-3.5" data-status={status}>
      {tag && <CourseTag courseId={assignment.courseId} code={assignment.course.code} className="min-w-14" />}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="leading-snug font-medium">
          <bdi className={assignment.isDone ? "text-muted line-through" : ""}>{assignment.title}</bdi>{" "}
          {!assignment.published && <span className="badge bg-warn-soft text-warn">{t("common.draft")}</span>}
        </p>
        <p className="text-sm">
          <span className={`font-semibold ${TONE[status]}`}>
            {status === "overdue" && <>{t("assign.late")} · </>}
            {status === "done" ? t("common.done") : countdown(assignment.dueAt, now, locale)}
          </span>
          <span className="text-muted"> · {formatDateTime(assignment.dueAt, locale)}</span>
        </p>
        {!compact && (
          <>
            {assignment.description && <MathText text={assignment.description} className="block text-sm" />}
            <div className="flex flex-wrap gap-2 pt-1 empty:hidden">
              {assignment.submitUrl && (
                <a href={assignment.submitUrl} target="_blank" rel="noopener noreferrer" className="chip chip-on min-h-11">
                  <Icon name="external" className="size-4" />
                  {t("assign.submitHere")}
                </a>
              )}
              {assignment.attachments.map(({ file }) => (
                <a key={file.id} href={`/api/files/${file.id}?download=1`} className="chip min-h-11 max-w-full">
                  <Icon name="download" className="size-4" />
                  <span className="truncate" dir="auto">{file.originalName}</span>
                </a>
              ))}
              {assignment.lecture?.published && (
                <Link href={`/lectures/${assignment.lecture.id}`} className="chip min-h-11 max-w-full">
                  <Icon name="book" className="size-4" />
                  <span className="truncate" dir="auto">{assignment.lecture.title}</span>
                </Link>
              )}
              {editable && (
                <Link href={`/manage/assignments/${assignment.id}`} className="chip min-h-11">{t("common.edit")}</Link>
              )}
            </div>
          </>
        )}
      </div>
      <AssignmentTick assignment={assignment} />
    </li>
  );
}
