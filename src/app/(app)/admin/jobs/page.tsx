import { getLocale, getTranslations } from "next-intl/server";
import { AutoRefresh } from "@/components/AutoRefresh";
import { PageTitle } from "@/components/PageTitle";
import { requirePageRole } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { db } from "@/lib/db";

const TONE: Record<string, string> = {
  QUEUED: "bg-bg text-muted",
  RUNNING: "bg-accent-soft text-accent",
  DONE: "bg-accent-soft text-ok",
  FAILED: "bg-danger-soft text-danger",
};

export default async function JobsPage() {
  await requirePageRole("ADMIN");
  const t = await getTranslations();
  const locale = await getLocale();
  const jobs = await db.job.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  // Show what each job is working on (the file's label), when it still exists.
  const resourceIds = jobs.map((job) => (JSON.parse(job.payload) as { resourceId?: string }).resourceId).filter((id): id is string => Boolean(id));
  const resources = await db.resource.findMany({ where: { id: { in: resourceIds } }, select: { id: true, label: true, progress: true } });
  const byId = new Map(resources.map((r) => [r.id, r]));
  const known = ["convert-pptx", "transcode-video", "merge-videos", "optimize-pdf"];
  return (
    <>
      <PageTitle back="/admin">{t("admin.jobs")}</PageTitle>
      {jobs.some((job) => job.status === "QUEUED" || job.status === "RUNNING") && <AutoRefresh seconds={5} />}
      {jobs.length === 0 ? (
        <p className="card muted">{t("admin.noJobs")}</p>
      ) : (
        <ul className="card divide-y divide-line p-0">
          {jobs.map((job) => {
            const resource = byId.get((JSON.parse(job.payload) as { resourceId?: string }).resourceId ?? "");
            return (
              <li key={job.id} className="space-y-1 px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium" dir="auto">{resource?.label ?? "—"}</span>
                  <span className={`badge ${TONE[job.status] ?? ""}`}>
                    {t(`admin.jobStates.${job.status}`)}
                    {job.status === "RUNNING" && resource?.progress != null ? ` ${resource.progress}%` : ""}
                  </span>
                </div>
                <p className="muted">
                  {known.includes(job.type) ? t(`admin.jobTypes.${job.type}`) : job.type} · {formatDateTime(job.createdAt, locale)}
                </p>
                {job.error && <p className="break-words text-sm text-danger" dir="ltr">{job.error}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
