import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db } from "./db";
import { paths } from "./env";
import { deleteStoredFiles, storeGenerated, storedPath } from "./files";
import { enqueue } from "./jobs";
import { runCommand, runCommandCode } from "./run";

// Slides exported from PowerPoint can be huge (full-size pictures, even the narration audio inside
// the PDF): a 148 MB file took minutes to show its first page on a phone. The viewer gets a smaller
// copy; the uploaded file stays untouched for "download original".
//
//   1. qpdf checks the PDF and repairs it if needed.
//   2. Ghostscript rewrites it with screen-quality pictures.
//   3. qpdf puts it in "fast web view" order, so the first page shows before the rest arrives.
//      (Ghostscript's own fast web view wrote files with a broken index: pdf.js coped, but other
//      readers lost pages.)
//   4. The result must have exactly as many pages as the input, or it is not used.

/** Use the compressed result only when it saves at least this share of the size. */
const MIN_SAVING = 0.1;

type Options = {
  gsBin?: string;
  qpdfBin?: string;
  timeoutMs?: number;
  /** Counts a PDF's pages (pdf.js by default; tests pass their own). */
  countPages?: (file: string) => Promise<number>;
};

/** Counts the pages of a PDF with pdf.js, the library that shows the slides to students. */
export async function pdfPageCount(file: string): Promise<number> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(await fs.promises.readFile(file)), useSystemFonts: false, verbosity: 0 });
  try {
    return (await task.promise).numPages;
  } finally {
    await task.destroy();
  }
}

/**
 * Job handler: makes the PDF a document shows smaller and sound. A failure never affects the slides:
 * the resource keeps showing the PDF it had, and is marked as tried so it is not retried at every start.
 */
export async function optimizePdf(payload: Record<string, string>, options: Options = {}): Promise<void> {
  const resource = await db.resource.findUnique({ where: { id: payload.resourceId ?? "" }, include: { file: true, pdfFile: true } });
  if (!resource?.pdfFile || resource.pdfOptimizedAt) return; // deleted, no PDF yet, or done already
  const current = resource.pdfFile;
  // Start from the uploaded PDF when there is one (best quality), else from the PDF made from PowerPoint.
  const source = resource.file?.mime === "application/pdf" ? resource.file : current;

  const gs = options.gsBin ?? process.env.GS_BIN ?? "gs";
  const qpdf = options.qpdfBin ?? process.env.QPDF_BIN ?? "qpdf";
  const timeoutMs = options.timeoutMs ?? 15 * 60_000;
  const countPages = options.countPages ?? pdfPageCount;
  const workDir = path.join(paths.tmp, `optimize-${randomBytes(8).toString("hex")}`);
  const file = (name: string) => path.join(workDir, name);
  const sizeOf = (name: string) => fs.promises.stat(name).then((s) => s.size, () => 0);
  // qpdf exits 3 when it finished with warnings (e.g. it had to repair the file) and 2 on errors.
  const qpdfRun = (args: string[], okCodes: number[]) => runCommandCode(qpdf, args, { timeoutMs, okCodes }).catch(() => null);

  try {
    await fs.promises.mkdir(workDir, { recursive: true });
    const pages = await countPages(storedPath(source));

    // 1. Repair first if the PDF has structural problems.
    let base = storedPath(source);
    const check = await qpdfRun(["--check", base], [2, 3]);
    const repaired = check !== null && check !== 0 && (await qpdfRun([base, file("repaired.pdf")], [3])) !== null && (await sizeOf(file("repaired.pdf"))) > 0;
    if (repaired) base = file("repaired.pdf");

    // 2. Compress.
    await runCommand(
      gs,
      [
        "-dSAFER", "-dBATCH", "-dNOPAUSE", "-dQUIET",
        "-sDEVICE=pdfwrite", "-dCompatibilityLevel=1.6",
        "-dPDFSETTINGS=/ebook", // pictures at 150 dpi: sharp on a phone, a fraction of the size
        `-sOutputFile=${file("compressed.pdf")}`,
        base,
      ],
      { timeoutMs },
    );
    if ((await sizeOf(file("compressed.pdf"))) === 0) throw new Error("Ghostscript produced no PDF");

    // 3. Fast web view (without qpdf the compressed file is used as it is).
    let output = file("compressed.pdf");
    if ((await qpdfRun(["--linearize", output, file("output.pdf")], [3])) !== null && (await sizeOf(file("output.pdf"))) > 0) output = file("output.pdf");

    // 4. Never lose a page.
    const outputPages = await countPages(output);
    if (outputPages !== pages) throw new Error(`the smaller PDF has ${outputPages} pages instead of ${pages}; the slides were kept as they were`);

    let chosen: { path: string } | { original: true } | null = null;
    if ((await sizeOf(output)) <= (await sizeOf(base)) * (1 - MIN_SAVING)) chosen = { path: output };
    else if (repaired) chosen = { path: base }; // not much smaller, but sound
    else if (source.id !== current.id) chosen = { original: true }; // the upload is already compact: show it
    if (!chosen) {
      await markTried(resource.id);
      return;
    }

    const next = "path" in chosen ? await storeGenerated(chosen.path, source.originalName, "application/pdf") : source;
    // Only if the resource still shows the PDF we started from (it may have been re-converted meanwhile).
    const { count } = await db.resource.updateMany({
      where: { id: resource.id, pdfFileId: current.id },
      data: { pdfFileId: next.id, pdfOptimizedAt: new Date() },
    });
    if (count === 0) {
      if (next.id !== source.id) await deleteStoredFiles([next.id]);
      return;
    }
    // The replaced PDF was made by us (from PowerPoint or an earlier run): remove it. The upload stays.
    if (current.id !== resource.fileId && current.id !== next.id) await deleteStoredFiles([current.id]);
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
