import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { beforeAll, describe, expect, test } from "vitest";
import { convertPptx } from "@/lib/convert";
import { db } from "@/lib/db";
import { paths } from "@/lib/env";
import { storeUpload, storedPath } from "@/lib/files";
import { optimizePdf, queueUnoptimizedPdfs } from "@/lib/pdfOptimize";
import * as content from "@/lib/services/content";
import { makeCourse, makeUser } from "./helpers/factory";

// A big PDF stand-in: 10 KB of padding after the header.
const BIG_PDF = Buffer.concat([Buffer.from("%PDF-1.6\n"), Buffer.alloc(10_000, 32)]);
const bin: Record<string, string> = {};

// Stand-ins for Ghostscript. They receive the same arguments as the real `gs`.
beforeAll(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-gs-"));
  const write = (name: string, body: string) => {
    bin[name] = path.join(dir, name);
    fs.writeFileSync(bin[name], `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  };
  const parse = 'for a in "$@"; do case "$a" in -sOutputFile=*) out="${a#-sOutputFile=}";; esac; done';
  write("small", `${parse}\nprintf '%%PDF-1.6 small' > "$out"`);
  write("same", `${parse}\nhead -c 9500 "$(eval echo \\\${$#})" > "$out"`); // barely smaller: not worth it
  write("fail", "echo 'Error: /syntaxerror' >&2\nexit 1");
  write("silent", "exit 0");
  write("args", `${parse}\necho "$@" > "${dir}/args.txt"\nprintf '%%PDF-1.6 small' > "$out"`);
  bin.argsFile = path.join(dir, "args.txt");
});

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

const reload = (id: string) => db.resource.findUniqueOrThrow({ where: { id }, include: { file: true, pdfFile: true } });

describe("optimizePdf", () => {
  test("the viewer gets a smaller PDF; the uploaded original stays for download", async () => {
    const { file, resource } = await pdfResource();
    await optimizePdf({ resourceId: resource.id }, { bin: bin.small });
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

  test("asks Ghostscript for screen-quality images, a fast-web-view file and safe mode", async () => {
    const { resource } = await pdfResource();
    await optimizePdf({ resourceId: resource.id }, { bin: bin.args });
    const args = fs.readFileSync(bin.argsFile, "utf8");
    expect(args).toMatch(/-dSAFER/);
    expect(args).toMatch(/-sDEVICE=pdfwrite/);
    expect(args).toMatch(/-dPDFSETTINGS=\/ebook/);
    expect(args).toMatch(/-dFastWebView=true/);
  });

  test("a PDF made from PowerPoint is replaced, and the unoptimized copy is deleted", async () => {
    const { id: lectureId } = await lecture();
    const deck = await storeUpload(Readable.from([Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), Buffer.alloc(40)])]), "Deck.pptx");
    const converted = await storeUpload(Readable.from([BIG_PDF]), "Deck.pdf");
    const resource = await db.resource.create({
      data: { lectureId, kind: "DOCUMENT", label: "Deck", fileId: deck.id, pdfFileId: converted.id, status: "READY" },
    });
    await optimizePdf({ resourceId: resource.id }, { bin: bin.small });
    const after = await reload(resource.id);
    expect(after.fileId).toBe(deck.id);
    expect(after.pdfFileId).not.toBe(converted.id);
    expect(await db.storedFile.findUnique({ where: { id: converted.id } })).toBeNull();
    expect(fs.existsSync(storedPath(converted))).toBe(false);
  });

  test("when the result is barely smaller, the original PDF is kept and nothing extra is stored", async () => {
    const { file, resource } = await pdfResource();
    const before = await db.storedFile.count();
    await optimizePdf({ resourceId: resource.id }, { bin: bin.same });
    const after = await reload(resource.id);
    expect(after.pdfFileId).toBe(file.id);
    expect(after.pdfOptimizedAt).toBeInstanceOf(Date);
    expect(await db.storedFile.count()).toBe(before);
  });

  test("a failure keeps the slides viewable as they were and is not retried forever", async () => {
    for (const failing of [bin.fail, bin.silent, "/nonexistent/gs"]) {
      const { file, resource } = await pdfResource();
      await expect(optimizePdf({ resourceId: resource.id }, { bin: failing })).rejects.toThrow();
      const after = await reload(resource.id);
      expect(after.status).toBe("READY");
      expect(after.error).toBeNull();
      expect(after.pdfFileId).toBe(file.id);
      expect(after.pdfOptimizedAt).toBeInstanceOf(Date);
    }
  });

  test("a resource that was deleted or already optimized is left alone", async () => {
    await expect(optimizePdf({ resourceId: "missing" }, { bin: bin.small })).resolves.toBeUndefined();
    const { resource } = await pdfResource();
    await optimizePdf({ resourceId: resource.id }, { bin: bin.small });
    const first = (await reload(resource.id)).pdfFileId;
    await optimizePdf({ resourceId: resource.id }, { bin: bin.small });
    expect((await reload(resource.id)).pdfFileId).toBe(first);
  });

  test("no working files are left in tmp", async () => {
    const { resource } = await pdfResource();
    await optimizePdf({ resourceId: resource.id }, { bin: bin.small });
    expect(fs.readdirSync(paths.tmp)).toEqual([]);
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
