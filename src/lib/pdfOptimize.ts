import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db } from "./db";
import { paths } from "./env";
import { deleteStoredFiles, storeGenerated, storedPath } from "./files";
import { enqueue } from "./jobs";
import { runCommand } from "./run";

// Slides exported from PowerPoint can be huge (full-size pictures, even the narration audio inside
// the PDF): a 148 MB file took minutes to show its first page on a phone. Ghostscript rewrites the
// PDF with screen-quality pictures and in "fast web view" order, so the first page shows quickly.
// The viewer uses the smaller copy; the uploaded file stays untouched for "download original".

/** Use the result only when it saves at least this share of the size. */
const MIN_SAVING = 0.1;

/**
 * Job handler: makes the PDF a document shows smaller. A failure never affects the slides:
 * the resource keeps showing the PDF it had, and is marked as tried so it is not retried at every start.
 */
export async function optimizePdf(
  payload: Record<string, string>,
  options: { bin?: string; timeoutMs?: number } = {},
): Promise<void> {
  const resource = await db.resource.findUnique({ where: { id: payload.resourceId ?? "" }, include: { pdfFile: true } });
  if (!resource?.pdfFile || resource.pdfOptimizedAt) return; // deleted, no PDF yet, or done already
  const source = resource.pdfFile;

  const bin = options.bin ?? process.env.GS_BIN ?? "gs";
  const timeoutMs = options.timeoutMs ?? 15 * 60_000;
  const workDir = path.join(paths.tmp, `optimize-${randomBytes(8).toString("hex")}`);
  const output = path.join(workDir, "output.pdf");
  try {
    await fs.promises.mkdir(workDir, { recursive: true });
    await runCommand(
      bin,
      [
        "-dSAFER", "-dBATCH", "-dNOPAUSE", "-dQUIET",
        "-sDEVICE=pdfwrite", "-dCompatibilityLevel=1.6",
        "-dPDFSETTINGS=/ebook", // pictures at 150 dpi: sharp on a phone, a fraction of the size
        "-dFastWebView=true", // first page first, so the viewer can show it before the rest arrives
        `-sOutputFile=${output}`,
        storedPath(source),
      ],
      { timeoutMs },
    );
    const size = await fs.promises.stat(output).then((s) => s.size, () => 0);
    if (size === 0) throw new Error("Ghostscript produced no PDF");

    if (size <= Number(source.size) * (1 - MIN_SAVING)) {
      const smaller = await storeGenerated(output, source.originalName, "application/pdf");
      // Only if the resource still shows the PDF we started from (it may have been re-converted meanwhile).
      const { count } = await db.resource.updateMany({
        where: { id: resource.id, pdfFileId: source.id },
        data: { pdfFileId: smaller.id, pdfOptimizedAt: new Date() },
      });
      if (count === 0) {
        await deleteStoredFiles([smaller.id]);
        return;
      }
      // A PDF made from PowerPoint is ours to remove; an uploaded PDF is the original and stays.
      if (source.id !== resource.fileId) await deleteStoredFiles([source.id]);
      return;
    }
    await markTried(resource.id);
  } catch (error) {
    await markTried(resource.id);
    throw error;
  } finally {
    await fs.promises.rm(workDir, { recursive: true, force: true });
  }
}

const markTried = (resourceId: string) =>
  db.resource.updateMany({ where: { id: resourceId }, data: { pdfOptimizedAt: new Date() } });

/** Queues the optimization of one document's PDF. */
export const queuePdfOptimization = (resourceId: string) => enqueue("optimize-pdf", { resourceId });

/** At start: queues every ready document whose PDF was never optimized (e.g. uploaded before this existed). */
export async function queueUnoptimizedPdfs(): Promise<void> {
  const waiting = await db.resource.findMany({
    where: { kind: "DOCUMENT", status: "READY", pdfFileId: { not: null }, pdfOptimizedAt: null },
    select: { id: true },
  });
  if (waiting.length === 0) return;
  const open = await db.job.findMany({ where: { type: "optimize-pdf", status: { in: ["QUEUED", "RUNNING"] } }, select: { payload: true } });
  const queued = new Set(open.map((job) => (JSON.parse(job.payload) as { resourceId?: string }).resourceId));
  for (const { id } of waiting) if (!queued.has(id)) await queuePdfOptimization(id);
}
