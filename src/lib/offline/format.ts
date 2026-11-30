/** Keeps a left-to-right piece ("312 MB") in its order inside Arabic text (Unicode isolate). */
export const ltr = (text: string) => `\u2066${text}\u2069`;

/** A file size for people: "0.5 MB", "312 MB", "1.3 GB" (Latin digits in every language). */
export function formatSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return mb < 10 ? `${Number(mb.toFixed(1))} MB` : `${Math.round(mb)} MB`;
}
