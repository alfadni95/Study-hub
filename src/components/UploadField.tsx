"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { type UploadResult, uploadFiles } from "./upload";

export const ACCEPT = ".pdf,.ppt,.pptx,.mp3,.m4a,.wav,.ogg";

export function UploadErrors({ results }: { results: UploadResult[] }) {
  const t = useTranslations("manage");
  const failed = results.filter((r) => !r.ok);
  if (failed.length === 0) return null;
  return (
    <ul role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
      {failed.map((r) => (
        <li key={r.name} dir="auto">
          {t(r.error === "tooBig" ? "uploadTooBig" : r.error === "rejected" ? "uploadRejected" : "uploadFailed", { name: r.name })}
        </li>
      ))}
    </ul>
  );
}

/** Pick files and upload them straight away to the given endpoint. */
export function UploadField({
  url,
  label,
  accept = ACCEPT,
  maxMb,
  multiple = true,
  hint,
}: {
  url: string;
  label: string;
  accept?: string;
  maxMb: number;
  multiple?: boolean;
  /** Replaces the "several files, up to N MB each" line. */
  hint?: string;
}) {
  const t = useTranslations("manage");
  const router = useRouter();
  const [progress, setProgress] = useState<number | null>(null);
  const [results, setResults] = useState<UploadResult[]>([]);
  return (
    <div className="space-y-2">
      <label className="label" htmlFor={`upload-${url}`}>{label}</label>
      <input
        id={`upload-${url}`}
        type="file"
        multiple={multiple}
        accept={accept}
        disabled={progress !== null}
        className="input py-2 file:me-3 file:rounded-lg file:border-0 file:bg-accent-soft file:px-3 file:py-1 file:text-accent"
        onChange={async (event) => {
          const input = event.currentTarget;
          const files = [...(input.files ?? [])];
          if (files.length === 0) return;
          setResults([]);
          setProgress(0);
          setResults(await uploadFiles(url, files, setProgress));
          setProgress(null);
          input.value = "";
          router.refresh();
        }}
      />
      <p className="muted">{progress === null ? (hint ?? t("filesHint", { mb: maxMb })) : t("uploading", { pct: progress })}</p>
      {progress !== null && (
        <div className="h-2 overflow-hidden rounded-full bg-line">
          <div className="h-full bg-accent transition-all" style={{ width: `${progress}%` }} />
        </div>
      )}
      <UploadErrors results={results} />
    </div>
  );
}
