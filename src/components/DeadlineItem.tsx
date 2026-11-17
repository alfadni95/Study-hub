import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { toggleAssignmentDone } from "@/lib/actions/manage";
import { countdown, deadlineStatus, formatDateTime } from "@/lib/dates";
import type { AssignmentView } from "@/lib/services/assignments";
import { Icon } from "./Icon";
import { MathText } from "./Math";

const TONE = {
  done: { dot: "bg-ok", text: "text-muted" },
  overdue: { dot: "bg-danger", text: "text-danger" },
  soon: { dot: "bg-warn", text: "text-warn" },
  upcoming: { dot: "bg-accent", text: "text-muted" },
};

/** One assignment with its countdown and "done" tick. `compact` hides the details (Home). */
export async function DeadlineItem({ assignment, now, compact = false, editable = false }: { assignment: AssignmentView; now: Date; compact?: boolean; editable?: boolean }) {
  const t = await getTranslations();
  const locale = await getLocale();
  const status = deadlineStatus(assignment.dueAt, now, assignment.isDone);
  const tone = TONE[status];
  return (
    <li id={`a-${assignment.id}`} className="flex scroll-mt-20 gap-3 px-4 py-3" data-status={status}>
      <span className={`mt-2 size-2.5 shrink-0 rounded-full ${tone.dot}`} aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-x-2 font-medium">
          <span className="badge" dir="ltr">{assignment.course.code}</span>
          <span dir="auto" className={assignment.isDone ? "text-muted line-through" : ""}>{assignment.title}</span>
          {!assignment.published && <span className="badge bg-warn-soft text-warn">{t("common.draft")}</span>}
        </p>
        <p className={`text-sm ${tone.text}`}>
          <span className="font-medium">{status === "done" ? t("common.done") : countdown(assignment.dueAt, now, locale)}</span>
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
      <form action={toggleAssignmentDone} className="shrink-0">
        <input type="hidden" name="assignmentId" value={assignment.id} />
        <button
          type="submit"
          role="checkbox"
          aria-checked={assignment.isDone}
          aria-label={`${t("common.markDone")}: ${assignment.title}`}
          className={`flex size-11 items-center justify-center rounded-xl border ${
            assignment.isDone ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface text-transparent"
          }`}
        >
          <Icon name="check" className="size-5" />
        </button>
      </form>
    </li>
  );
}
