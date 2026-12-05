import { getLocale, getTranslations } from "next-intl/server";
import { toggleAssignmentDone } from "@/lib/actions/manage";
import { countdown, deadlineStatus, formatDateTime } from "@/lib/dates";
import type { OfflineContext } from "@/lib/offline/store";
import type { AssignmentView } from "@/lib/services/assignments";
import { DocumentCard } from "./DocumentCard";
import { Icon } from "./Icon";
import { MathText } from "./Math";

const TONE = { done: "text-muted", overdue: "text-danger", soon: "text-warn", upcoming: "text-muted" };

/**
 * The lecture's homework at the bottom of its page: the problem pages in the slide viewer, then a
 * small line with the time left and the due date.
 */
export async function LectureHomework({ assignments, now, offline }: { assignments: AssignmentView[]; now: Date; offline: OfflineContext }) {
  const t = await getTranslations();
  const locale = await getLocale();
  // Only the first problem sheet opens by itself.
  const firstPdf = assignments.flatMap((a) => a.attachments).find(({ file }) => file.mime === "application/pdf")?.file.id;
  return (
    <section id="homework" className="space-y-2">
      <h2 className="h2 flex items-center gap-2"><Icon name="clipboard" className="size-5" /> {t("lecture.homework")}</h2>
      {assignments.map((assignment) => {
        const status = deadlineStatus(assignment.dueAt, now, assignment.isDone);
        const pdfs = assignment.attachments.filter(({ file }) => file.mime === "application/pdf");
        const others = assignment.attachments.filter(({ file }) => file.mime !== "application/pdf");
        return (
          <article key={assignment.id} className="card space-y-3" data-assignment={assignment.id} data-status={status}>
            <p className="flex flex-wrap items-center gap-x-2 font-medium">
              <span dir="auto" className={assignment.isDone ? "text-muted line-through" : ""}>{assignment.title}</span>
              {!assignment.published && <span className="badge bg-warn-soft text-warn">{t("common.draft")}</span>}
            </p>
            {assignment.description && <MathText text={assignment.description} className="block text-sm" />}
            {pdfs.map(({ file }, i) => (
                <DocumentCard
                  key={file.id}
                  defaultOpen={file.id === firstPdf}
                  offline={offline}
                  item={{
                    id: file.id,
                    label: pdfs.length > 1 ? `${t("lecture.homeworkPages")} ${i + 1}` : t("lecture.homeworkPages"),
                    status: "READY",
                    pdfUrl: `/api/files/${file.id}`,
                    originalUrl: `/api/files/${file.id}?download=1`,
                    initialPage: 1,
                    notes: false,
                    remember: false,
                    fileId: file.id,
                    size: Number(file.size),
                  }}
                />
            ))}
            {(assignment.submitUrl || others.length > 0) && (
              <div className="flex flex-wrap gap-2">
                {assignment.submitUrl && (
                  <a href={assignment.submitUrl} target="_blank" rel="noopener noreferrer" className="chip chip-on min-h-11">
                    <Icon name="external" className="size-4" />
                    {t("assign.submitHere")}
                  </a>
                )}
                {others.map(({ file }) => (
                  <a key={file.id} href={`/api/files/${file.id}?download=1`} className="chip min-h-11 max-w-full">
                    <Icon name="download" className="size-4" />
                    <span className="truncate" dir="auto">{file.originalName}</span>
                  </a>
                ))}
              </div>
            )}
            <div className="flex items-center gap-3">
              <p className={`min-w-0 flex-1 text-xs ${TONE[status]}`} data-due>
                <span className="font-medium">{status === "done" ? t("common.done") : countdown(assignment.dueAt, now, locale)}</span>
                <span className="text-muted"> · {formatDateTime(assignment.dueAt, locale)}</span>
              </p>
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
            </div>
          </article>
        );
      })}
    </section>
  );
}
