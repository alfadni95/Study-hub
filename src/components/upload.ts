export type UploadResult = { name: string; ok: boolean; error?: "rejected" | "tooBig" | "failed" };

/** Uploads files one at a time to an upload endpoint, reporting overall progress (0–100). */
export async function uploadFiles(url: string, files: File[], onProgress: (pct: number) => void): Promise<UploadResult[]> {
  const total = files.reduce((sum, f) => sum + f.size, 0) || 1;
  let sent = 0;
  const results: UploadResult[] = [];
  for (const file of files) {
    results.push(
      await new Promise<UploadResult>((resolve) => {
        const xhr = new XMLHttpRequest();
        const body = new FormData();
        body.append("file", file, file.name);
        xhr.open("POST", url);
        xhr.upload.onprogress = (event) => onProgress(Math.min(99, Math.round(((sent + event.loaded) / total) * 100)));
        xhr.onerror = () => resolve({ name: file.name, ok: false, error: "failed" });
        xhr.onload = () => {
          if (xhr.status === 200) resolve({ name: file.name, ok: true });
          else resolve({ name: file.name, ok: false, error: xhr.status === 413 ? "tooBig" : xhr.status === 415 ? "rejected" : "failed" });
        };
        xhr.send(body);
      }),
    );
    sent += file.size;
  }
  onProgress(100);
  return results;
}
