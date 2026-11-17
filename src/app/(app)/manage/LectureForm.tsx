"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { saveLecture } from "@/lib/actions/manage";
import { ACCEPT, UploadErrors } from "@/components/UploadField";
import { type UploadResult, uploadFiles } from "@/components/upload";

type LectureFields = { id: string; number: number; title: string; date: string; published: boolean };

/** One form for a lecture: details plus (for a new lecture) several files at once. */
export function LectureForm({ courseId, lecture, nextNumber = 1, maxMb }: { courseId: string; lecture?: LectureFields; nextNumber?: number; maxMb: number }) {
  const t = useTranslations();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [results, setResults] = useState<UploadResult[]>([]);

  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const files = (data.getAll("files") as File[]).filter((f) => f.size > 0);
        data.delete("files");
        setBusy(true);
        setError(undefined);
        setSaved(false);
        const state = await saveLecture({}, data);
        if (state.error || !state.data) {
          setError(state.error ?? "generic");
          setBusy(false);
          return;
        }
        let uploaded: UploadResult[] = [];
        if (files.length > 0) {
          setProgress(0);
          uploaded = await uploadFiles(`/api/upload?lectureId=${state.data.lectureId}`, files, setProgress);
          setResults(uploaded);
          setProgress(null);
        }
        setBusy(false);
        if (state.data.created) {
          // Stay on the page to show upload problems; otherwise open the new lecture.
          if (uploaded.every((r) => r.ok)) router.push(`/manage/lectures/${state.data.lectureId}`);
          else router.refresh();
          form.reset();
        } else {
          setSaved(true);
          router.refresh();
        }
      }}
    >
      <input type="hidden" name="courseId" value={courseId} />
      {lecture && <input type="hidden" name="id" value={lecture.id} />}
      <div className="grid grid-cols-[5rem_1fr] gap-2">
        <div>
          <label className="label" htmlFor="number">{t("manage.number")}</label>
          <input id="number" name="number" type="number" min={0} max={999} defaultValue={lecture?.number ?? nextNumber} required className="input" />
        </div>
        <div>
          <label className="label" htmlFor="lecture-title">{t("manage.lectureTitle")}</label>
          <input id="lecture-title" name="title" defaultValue={lecture?.title} required maxLength={200} dir="auto" className="input" />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="date">{t("manage.date")} ({t("common.optional")})</label>
        <input id="date" name="date" type="date" defaultValue={lecture?.date} className="input" />
      </div>
      {!lecture && (
        <div>
          <label className="label" htmlFor="files">{t("manage.files")}</label>
          <input
            id="files"
            name="files"
            type="file"
            multiple
            accept={ACCEPT}
            className="input py-2 file:me-3 file:rounded-lg file:border-0 file:bg-accent-soft file:px-3 file:py-1 file:text-accent"
          />
          <p className="muted mt-1">{t("manage.filesHint", { mb: maxMb })}</p>
        </div>
      )}
      {!lecture && (
        <label className="flex min-h-11 cursor-pointer items-center gap-2">
          <input type="checkbox" name="generatePack" className="size-5" />
          {t("pack.generate")}
        </label>
      )}
      <label className="flex min-h-11 cursor-pointer items-center gap-2">
        <input type="checkbox" name="published" defaultChecked={lecture?.published ?? true} className="size-5" />
        {t("manage.publishNow")}
      </label>
      {progress !== null && (
        <div>
          <p className="muted">{t("manage.uploading", { pct: progress })}</p>
          <div className="h-2 overflow-hidden rounded-full bg-line">
            <div className="h-full bg-accent transition-all" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}
      {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{t(`errors.${error}`)}</p>}
      <UploadErrors results={results} />
      {saved && <p className="text-sm text-ok">{t("common.saved")}</p>}
      <button type="submit" disabled={busy} className="btn btn-primary">
        {lecture ? t("common.save") : t("common.create")}
      </button>
    </form>
  );
}
