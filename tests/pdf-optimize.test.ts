import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { beforeAll, describe, expect, test } from "vitest";
import { convertPptx } from "@/lib/convert";
import { db } from "@/lib/db";
import { paths } from "@/lib/env";
import { storeUpload, storedPath } from "@/lib/files";
import { optimizePdf, pdfPageCount, queueUnoptimizedPdfs } from "@/lib/pdfOptimize";
import * as content from "@/lib/services/content";
import { makeCourse, makeUser } from "./helpers/factory";

// A big PDF stand-in: 10 KB of padding after the header.
const BIG_PDF = Buffer.concat([Buffer.from("%PDF-1.6\n"), Buffer.alloc(10_000, 32)]);
const bin: Record<string, string> = {};
// The stand-in PDFs are not real, so tests count pages themselves: every PDF has 5 pages.
const fivePages = async () => 5;

// Stand-ins for Ghostscript and qpdf. They receive the same arguments as the real programs.
beforeAll(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-pdf-tools-"));
  const write = (name: string, body: string) => {
    bin[name] = path.join(dir, name);
    fs.writeFileSync(bin[name], `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  };
  const out = 'for a in "$@"; do case "$a" in -sOutputFile=*) out="${a#-sOutputFile=}";; esac; done';
  const last = '$(eval echo \\${$#})';
  write("small", `${out}\nprintf '%%PDF-1.6 small' > "$out"`);
  write("same", `${out}\nhead -c 9500 "${last}" > "$out"`); // barely smaller: not worth it
  write("fail", "echo 'Error: /syntaxerror' >&2\nexit 1");
  write("silent", "exit 0");
  write("args", `${out}\necho "$@" > "${dir}/gs-args.txt"\nprintf '%%PDF-1.6 small' > "$out"`);
  bin.gsArgs = path.join(dir, "gs-args.txt");
  // qpdf: `--check <in>`, `--linearize <in> <out>`, `<in> <out>` (rewrite = repair)
  write("qpdfClean", `echo "$@" >> "${dir}/qpdf-calls.txt"\nif [ "$1" = "--check" ]; then exit 0; fi\nif [ "$1" = "--linearize" ]; then cp "$2" "$3"; exit 0; fi\ncp "$1" "$2"`);
  bin.qpdfCalls = path.join(dir, "qpdf-calls.txt");
  write("qpdfDamaged", `if [ "$1" = "--check" ]; then exit 3; fi\nif [ "$1" = "--linearize" ]; then cp "$2" "$3"; exit 0; fi\nhead -c 9800 "$1" > "$2"; exit 3`);
});

const tools = (gs: string, qpdf = bin.qpdfClean) => ({ gsBin: gs, qpdfBin: qpdf, countPages: fivePages });

async function lecture() {
  const admin = await makeUser("ADMIN");
  const course = await makeCourse();
  return content.saveLecture(admin, { courseId: course.id, number: 1, title: "L", published: true });
}

/** A PDF uploaded as is: the original and the viewed PDF are the same file. */
async function pdfResource() {
  const { id: lectureId } = await lecture();
  const file = await storeUpload(Readable.from([BIG_PDF]), "Lecture 3.pdf");
  const resource = await db.resource.create({
    data: { lectureId, kind: "DOCUMENT", label: "Lecture 3", fileId: file.id, pdfFileId: file.id, status: "READY" },
  });
  return { file, resource };
}

/** A PowerPoint whose PDF was made by the site. */
async function pptxResource(pdf: Buffer = BIG_PDF) {
  const { id: lectureId } = await lecture();
  const deck = await storeUpload(Readable.from([Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), Buffer.alloc(40)])]), "Deck.pptx");
  const converted = await storeUpload(Readable.from([pdf]), "Deck.pdf");
  const resource = await db.resource.create({
    data: { lectureId, kind: "DOCUMENT", label: "Deck", fileId: deck.id, pdfFileId: converted.id, status: "READY" },
  });
  return { deck, converted, resource };
}

const reload = (id: string) => db.resource.findUniqueOrThrow({ where: { id }, include: { file: true, pdfFile: true } });
const gone = async (file: { id: string; storedName: string }) =>
  (await db.storedFile.findUnique({ where: { id: file.id } })) === null && !fs.existsSync(storedPath(file));

describe("optimizePdf", () => {
  test("the viewer gets a smaller PDF; the uploaded original stays for download", async () => {
    const { file, resource } = await pdfResource();
    await optimizePdf({ resourceId: resource.id }, tools(bin.small));
    const after = await reload(resource.id);
    expect(after.fileId).toBe(file.id);
    expect(fs.readFileSync(storedPath(file)).equals(BIG_PDF)).toBe(true);
    expect(after.pdfFileId).not.toBe(file.id);
    expect(after.pdfFile?.mime).toBe("application/pdf");
    expect(after.pdfFile?.originalName).toBe("Lecture 3.pdf");
    expect(fs.readFileSync(storedPath(after.pdfFile!), "utf8")).toBe("%PDF-1.6 small");
    expect(after.pdfOptimizedAt).toBeInstanceOf(Date);
    expect(after.status).toBe("READY");
  });

  test("Ghostscript only compresses; qpdf checks the input and makes the fast-web-view copy", async () => {
    const { resource } = await pdfResource();
    fs.rmSync(bin.qpdfCalls, { force: true });
    await optimizePdf({ resourceId: resource.id }, tools(bin.args));
    const args = fs.readFileSync(bin.gsArgs, "utf8");
    expect(args).toMatch(/-dSAFER/);
    expect(args).toMatch(/-sDEVICE=pdfwrite/);
    expect(args).toMatch(/-dPDFSETTINGS=\/ebook/);
    expect(args).not.toMatch(/FastWebView/); // it wrote PDFs with a broken index
    const calls = fs.readFileSync(bin.qpdfCalls, "utf8");
    expect(calls).toMatch(/^--check /m);
    expect(calls).toMatch(/^--linearize .*compressed\.pdf .*output\.pdf$/m);
  });

  test("a result that lost pages is never used", async () => {
    const { file, resource } = await pdfResource();
    let calls = 0;
    const losesAPage = async () => (++calls === 1 ? 5 : 4);
    await expect(optimizePdf({ resourceId: resource.id }, { gsBin: bin.small, qpdfBin: bin.qpdfClean, countPages: losesAPage })).rejects.toThrow(/4 pages instead of 5/);
    const after = await reload(resource.id);
    expect(after.pdfFileId).toBe(file.id);
    expect(after.pdfOptimizedAt).toBeInstanceOf(Date);
  });

  test("without qpdf the compressed PDF is used as it is", async () => {
    const { resource } = await pdfResource();
    await optimizePdf({ resourceId: resource.id }, tools(bin.small, "/nonexistent/qpdf"));
    const after = await reload(resource.id);
    expect(fs.readFileSync(storedPath(after.pdfFile!), "utf8")).toBe("%PDF-1.6 small");
  });

  test("a PDF made from PowerPoint is replaced, and the unoptimized copy is deleted", async () => {
    const { deck, converted, resource } = await pptxResource();
    await optimizePdf({ resourceId: resource.id }, tools(bin.small));
    const after = await reload(resource.id);
    expect(after.fileId).toBe(deck.id);
    expect(after.pdfFileId).not.toBe(converted.id);
    expect(await gone(converted)).toBe(true);
  });

  test("a damaged PDF from PowerPoint is repaired even when compressing saves little", async () => {
    const { converted, resource } = await pptxResource();
    await optimizePdf({ resourceId: resource.id }, tools(bin.same, bin.qpdfDamaged));
    const after = await reload(resource.id);
    expect(after.pdfFileId).not.toBe(converted.id);
    expect(fs.statSync(storedPath(after.pdfFile!)).size).toBe(9800); // qpdf's repaired copy
    expect(await gone(converted)).toBe(true);
  });

  test("optimizing again starts from the upload and replaces the earlier copy", async () => {
    const { file, resource } = await pdfResource();
    const earlier = await storeUpload(Readable.from([Buffer.from("%PDF-1.6 earlier copy")]), "Lecture 3.pdf");
    await db.resource.update({ where: { id: resource.id }, data: { pdfFileId: earlier.id } });
    fs.rmSync(bin.qpdfCalls, { force: true });
    await optimizePdf({ resourceId: resource.id }, tools(bin.small));
    expect(fs.readFileSync(bin.qpdfCalls, "utf8")).toContain(`--check ${storedPath(file)}`);
    const after = await reload(resource.id);
    expect(fs.readFileSync(storedPath(after.pdfFile!), "utf8")).toBe("%PDF-1.6 small");
    expect(await gone(earlier)).toBe(true);
    expect(fs.existsSync(storedPath(file))).toBe(true);
  });

  test("when the upload is already compact, the viewer goes back to it and the earlier copy is removed", async () => {
    const { file, resource } = await pdfResource();
    const earlier = await storeUpload(Readable.from([Buffer.from("%PDF-1.6 earlier copy")]), "Lecture 3.pdf");
    await db.resource.update({ where: { id: resource.id }, data: { pdfFileId: earlier.id } });
    await optimizePdf({ resourceId: resource.id }, tools(bin.same));
    const after = await reload(resource.id);
    expect(after.pdfFileId).toBe(file.id);
    expect(await gone(earlier)).toBe(true);
  });

  test("when the result is barely smaller, the original PDF is kept and nothing extra is stored", async () => {
    const { file, resource } = await pdfResource();
    const before = await db.storedFile.count();
    await optimizePdf({ resourceId: resource.id }, tools(bin.same));
    const after = await reload(resource.id);
    expect(after.pdfFileId).toBe(file.id);
    expect(after.pdfOptimizedAt).toBeInstanceOf(Date);
    expect(await db.storedFile.count()).toBe(before);
  });

  test("a failure keeps the slides viewable as they were and is not retried forever", async () => {
    for (const failing of [bin.fail, bin.silent, "/nonexistent/gs"]) {
      const { file, resource } = await pdfResource();
      await expect(optimizePdf({ resourceId: resource.id }, tools(failing))).rejects.toThrow();
      const after = await reload(resource.id);
      expect(after.status).toBe("READY");
      expect(after.error).toBeNull();
      expect(after.pdfFileId).toBe(file.id);
      expect(after.pdfOptimizedAt).toBeInstanceOf(Date);
    }
  });

  test("a resource that was deleted or already optimized is left alone", async () => {
    await expect(optimizePdf({ resourceId: "missing" }, tools(bin.small))).resolves.toBeUndefined();
    const { resource } = await pdfResource();
    await optimizePdf({ resourceId: resource.id }, tools(bin.small));
    const first = (await reload(resource.id)).pdfFileId;
    await optimizePdf({ resourceId: resource.id }, tools(bin.small));
    expect((await reload(resource.id)).pdfFileId).toBe(first);
  });

  test("no working files are left in tmp", async () => {
    const { resource } = await pdfResource();
    await optimizePdf({ resourceId: resource.id }, tools(bin.small));
    expect(fs.readdirSync(paths.tmp)).toEqual([]);
  });

  const hasTools = ["gs", "qpdf"].every((tool) => spawnSync("sh", ["-c", `command -v ${tool}`]).status === 0);
  test.skipIf(!hasTools)("with the real Ghostscript and qpdf, every page is kept", async () => {
    const { id: lectureId } = await lecture();
    const slides = fs.readFileSync(path.join(import.meta.dirname, "e2e/fixtures/slides.pdf"));
    const file = await storeUpload(Readable.from([slides]), "Sampling.pdf");
    const resource = await db.resource.create({ data: { lectureId, kind: "DOCUMENT", label: "Sampling", fileId: file.id, pdfFileId: file.id, status: "READY" } });
    await optimizePdf({ resourceId: resource.id });
    const after = await reload(resource.id);
    expect(after.pdfOptimizedAt).toBeInstanceOf(Date);
    expect(await pdfPageCount(storedPath(after.pdfFile!))).toBe(5);
  });
});

describe("queueing", () => {
  const optimizeJobs = async (resourceId: string) =>
    (await db.job.findMany({ where: { type: "optimize-pdf" } })).filter((job) => JSON.parse(job.payload).resourceId === resourceId);

  test("existing slides that were never optimized are queued once, at start", async () => {
    const { resource } = await pdfResource();
    await queueUnoptimizedPdfs();
    await queueUnoptimizedPdfs();
    expect(await optimizeJobs(resource.id)).toHaveLength(1);
  });

  test("a job that failed before it ran (picked up by an older version of the site) is queued again", async () => {
    const { resource } = await pdfResource();
    await db.job.create({
      data: { type: "optimize-pdf", payload: JSON.stringify({ resourceId: resource.id }), status: "FAILED", error: 'No handler for job type "optimize-pdf"' },
    });
    await queueUnoptimizedPdfs();
    const jobs = await optimizeJobs(resource.id);
    expect(jobs.map((job) => job.status).sort()).toEqual(["FAILED", "QUEUED"]);
  });

  test("optimized, processing and non-document resources are not queued", async () => {
    const { resource: done } = await pdfResource();
    await db.resource.update({ where: { id: done.id }, data: { pdfOptimizedAt: new Date() } });
    const { resource: busy } = await pdfResource();
    await db.resource.update({ where: { id: busy.id }, data: { status: "PROCESSING" } });
    await queueUnoptimizedPdfs();
    expect(await optimizeJobs(done.id)).toHaveLength(0);
    expect(await optimizeJobs(busy.id)).toHaveLength(0);
  });

  test("a PowerPoint conversion queues the optimization of its PDF", async () => {
    const { id: lectureId } = await lecture();
    const deck = await storeUpload(Readable.from([Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), Buffer.alloc(40)])]), "Deck.pptx");
    const resource = await db.resource.create({ data: { lectureId, kind: "DOCUMENT", label: "Deck", fileId: deck.id, status: "PROCESSING" } });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-soffice-"));
    const soffice = path.join(dir, "soffice");
    fs.writeFileSync(soffice, '#!/bin/sh\nwhile [ $# -gt 1 ]; do if [ "$1" = "--outdir" ]; then out="$2"; fi; shift; done\nprintf "%%PDF-1.4" > "$out/input.pdf"\n', { mode: 0o755 });
    await convertPptx({ resourceId: resource.id }, { bin: soffice });
    expect(await optimizeJobs(resource.id)).toHaveLength(1);
  });
});
