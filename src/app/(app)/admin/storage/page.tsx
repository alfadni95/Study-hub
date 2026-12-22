import { getLocale, getTranslations } from "next-intl/server";
import { Icon } from "@/components/Icon";
import { PageTitle } from "@/components/PageTitle";
import { backupNow } from "@/lib/actions/admin";
import { requirePageRole } from "@/lib/auth";
import { listBackups } from "@/lib/backup";
import { formatDateTime } from "@/lib/dates";
import { formatBytes, storageSummary, uploadsInProgress } from "@/lib/services/admin";

export default async function StoragePage() {
  await requirePageRole("ADMIN");
  const t = await getTranslations();
  const locale = await getLocale();
  const storage = await storageSummary();
  const backups = await listBackups();
  const uploads = await uploadsInProgress();
  const rows = [
    { label: t("admin.videos"), value: storage.videoBytes },
    { label: t("admin.otherFiles"), value: storage.otherBytes },
    { label: t("admin.database"), value: storage.databaseBytes },
    { label: t("admin.free"), value: storage.disk.free },
  ];
  return (
    <div className="space-y-10">
      <PageTitle back="/admin">{t("admin.storage")}</PageTitle>

      <section className="space-y-4">
        {storage.disk.warning && (
          <p role="alert" className="rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn">{t("admin.diskWarning")}</p>
        )}
        <div>
          <p className="font-medium">{t("admin.diskUsed", { pct: storage.disk.usedPercent })}</p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line">
            <div className={`h-full rounded-full ${storage.disk.warning ? "bg-warn" : "bg-accent"}`} style={{ width: `${storage.disk.usedPercent}%` }} />
          </div>
        </div>
        <dl className="rows">
          {rows.map((row) => (
            <div key={row.label} className="flex justify-between gap-3 py-3">
              <dt>{row.label}</dt>
              <dd className="tabular-nums" dir="ltr">{formatBytes(row.value)}</dd>
            </div>
          ))}
        </dl>
      </section>

      {uploads.length > 0 && (
        <section className="space-y-4">
          <h2 className="h2">{t("admin.uploadsInProgress")}</h2>
          <ul className="rows">
            {uploads.map((upload) => (
              <li key={upload.id} className="py-3">
                <span className="block leading-snug"><bdi>{upload.originalName}</bdi></span>
                <span className="muted">
                  <span dir="auto">{upload.user.name}</span> · <span dir="ltr">{formatBytes(Number(upload.size))}</span> · {formatDateTime(upload.updatedAt, locale)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-4">
        <h2 className="h2">{t("admin.backups")}</h2>
        <p className="muted">{t("admin.backupHint")}</p>
        {backups.length === 0 ? (
          <p className="muted">{t("admin.noBackups")}</p>
        ) : (
          <ul className="rows">
            {backups.map((backup) => (
              <li key={backup.name}>
                <a href={`/api/admin/backups/${backup.name}`} className="flex min-h-12 items-center gap-2">
                  <Icon name="download" className="size-4 text-muted" />
                  <span className="min-w-0 flex-1 truncate text-sm" dir="ltr">{backup.name}</span>
                  <span className="muted tabular-nums" dir="ltr">{formatBytes(backup.size)}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
        <form action={backupNow}>
          <button type="submit" className="btn" data-backup-now>{t("admin.backupNow")}</button>
        </form>
      </section>
    </div>
  );
}
