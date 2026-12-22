import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { MathText } from "@/components/Math";
import { PageTitle } from "@/components/PageTitle";
import { resolveReport } from "@/lib/actions/pack";
import { requireUser } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { isStaff } from "@/lib/permissions";
import { countReports, listReports } from "@/lib/services/packs";

export default async function ReportsPage() {
  const user = await requireUser();
  if (!isStaff(user)) notFound();
  const t = await getTranslations();
  const locale = await getLocale();
  const [reports, openCount] = await Promise.all([listReports(user, "OPEN"), countReports(user, "OPEN")]);
  return (
    <>
      <PageTitle back="/manage">{t("admin.reports")} ({openCount})</PageTitle>
      {reports.length === 0 && <p className="muted py-4">{t("admin.noReports")}</p>}
      <ul className="rows empty:hidden">
        {reports.map((report) => (
          <li key={report.id} className="space-y-3 py-5" data-report={report.id}>
            <p className="flex flex-wrap items-center gap-2">
              <span className="badge">{t(`admin.parts.${report.part}`)}</span>
              <Link href={`/lectures/${report.lecture.id}`} className="min-w-0 text-sm text-accent underline" dir="auto">
                {report.lecture.course.code} · {t("course.lectureN", { n: report.lecture.number })} · {report.lecture.title}
              </Link>
            </p>
            {report.excerpt && (
              <p className="rounded-xl bg-soft p-3 text-sm">
                <span className="muted">{t("admin.about")}: </span>
                <MathText text={report.excerpt} />
              </p>
            )}
            <p dir="auto" className="whitespace-pre-wrap">{report.message}</p>
            <p className="muted">{t("admin.reportedBy", { name: report.user.name })} · {formatDateTime(report.createdAt, locale)}</p>
            <form action={resolveReport} className="space-y-2">
              <input type="hidden" name="id" value={report.id} />
              <input name="resolution" maxLength={2000} placeholder={t("admin.resolutionNote")} aria-label={t("admin.resolutionNote")} dir="auto" className="input" />
              <div className="flex gap-2">
                <button type="submit" name="status" value="RESOLVED" className="btn btn-primary">{t("admin.resolve")}</button>
                <button type="submit" name="status" value="DISMISSED" className="btn">{t("admin.dismiss")}</button>
              </div>
            </form>
          </li>
        ))}
      </ul>
    </>
  );
}
