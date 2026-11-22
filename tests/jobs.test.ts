import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { convertPptx } from "@/lib/convert";
import { db } from "@/lib/db";
import { paths } from "@/lib/env";
import { storeUpload, storedPath } from "@/lib/files";
import { enqueue, recoverStaleJobs, registerHandler, runPendingJobs } from "@/lib/jobs";
import * as content from "@/lib/services/content";
import { saveDocumentPage } from "@/lib/services/study";
import { makeCourse, makeUser } from "./helpers/factory";

const ZIP = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), Buffer.alloc(40)]);
const bin: Record<string, string> = {};

// Stand-ins for LibreOffice. They receive the same arguments as the real `soffice`.
beforeAll(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-soffice-"));
  const write = (name: string, body: string) => {
    bin[name] = path.join(dir, name);
    fs.writeFileSync(bin[name], `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  };
  const parse = 'while [ $# -gt 1 ]; do if [ "$1" = "--outdir" ]; then out="$2"; fi; shift; done; in="$1"';
  write("ok", `${parse}\nprintf '%%PDF-1.4 converted' > "$out/$(basename "\${in%.*}").pdf"`);
  write("fail", "echo 'Error: source file could not be loaded' >&2\nexit 1");
  write("silent", "exit 0"); // exits fine but writes no PDF
  write("slow", "sleep 30");
});

async function pptxResource() {
  const admin = await makeUser("ADMIN");
  const course = await makeCourse();
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "L", published: true });
  const file = await storeUpload(Readable.from([ZIP]), "Week 3 deck.pptx");
  const resource = await db.resource.create({
    data: { lectureId: lecture.id, kind: "DOCUMENT", label: "Week 3 deck", fileId: file.id, status: "PROCESSING" },
  });
  return { admin, lecture, file, resource };
}
const reload = (id: string) => db.resource.findUniqueOrThrow({ where: { id }, include: { pdfFile: true } });

describe("convertPptx", () => {
  test("success: the resource becomes READY with a stored PDF", async () => {
    const { resource } = await pptxResource();
    await convertPptx({ resourceId: resource.id }, { bin: bin.ok });
    const after = await reload(resource.id);
    expect(after.status).toBe("READY");
    expect(after.pdfFile?.mime).toBe("application/pdf");
    expect(after.pdfFile?.originalName).toBe("Week 3 deck.pdf");
    expect(fs.readFileSync(storedPath(after.pdfFile!), "utf8")).toBe("%PDF-1.4 converted");
  });

  test("a failing converter marks the resource FAILED and keeps the original file", async () => {
    const { resource, file } = await pptxResource();
    await expect(convertPptx({ resourceId: resource.id }, { bin: bin.fail })).rejects.toThrow();
    const after = await reload(resource.id);
    expect(after.status).toBe("FAILED");
    expect(after.error).toBeTruthy();
    expect(after.pdfFileId).toBeNull();
    expect(fs.existsSync(storedPath(file))).toBe(true);
  });

  test("a converter that produces no PDF marks the resource FAILED", async () => {
    const { resource } = await pptxResource();
    await expect(convertPptx({ resourceId: resource.id }, { bin: bin.silent })).rejects.toThrow();
    expect((await reload(resource.id)).status).toBe("FAILED");
  });

  test("a converter that hangs is stopped at the timeout and the resource is FAILED 'timed out'", async () => {
    const { resource } = await pptxResource();
    const started = Date.now();
    await expect(convertPptx({ resourceId: resource.id }, { bin: bin.slow, timeoutMs: 1000 })).rejects.toThrow(/timed out/);
    expect(Date.now() - started).toBeLessThan(8000);
    const after = await reload(resource.id);
    expect(after.status).toBe("FAILED");
    expect(after.error).toMatch(/timed out/);
  });

  test("a missing converter program marks the resource FAILED instead of crashing", async () => {
    const { resource } = await pptxResource();
    await expect(convertPptx({ resourceId: resource.id }, { bin: "/nonexistent/soffice" })).rejects.toThrow();
    expect((await reload(resource.id)).status).toBe("FAILED");
  });

  test("no working files are left in tmp", async () => {
    const { resource } = await pptxResource();
    await convertPptx({ resourceId: resource.id }, { bin: bin.ok });
    expect(fs.readdirSync(paths.tmp)).toEqual([]);
  });

  test("a resource deleted before its job runs is skipped quietly", async () => {
    await expect(convertPptx({ resourceId: "gone" }, { bin: bin.ok })).resolves.toBeUndefined();
  });
});

describe("job runner", () => {
  test("jobs run one at a time, oldest first, and end DONE or FAILED", async () => {
    let running = 0;
    let maxRunning = 0;
    const order: string[] = [];
    registerHandler("test-slow", async (payload) => {
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((r) => setTimeout(r, 50));
      order.push(payload.n);
      running -= 1;
      if (payload.n === "2") throw new Error("boom");
    });
    const jobs = [];
    for (const n of ["1", "2", "3"]) jobs.push(await enqueue("test-slow", { n }));
    await Promise.all([runPendingJobs(), runPendingJobs(), runPendingJobs()]);
    expect(maxRunning).toBe(1);
    expect(order).toEqual(["1", "2", "3"]);
    const after = await db.job.findMany({ where: { id: { in: jobs.map((j) => j.id) } }, orderBy: { createdAt: "asc" } });
    expect(after.map((j) => j.status)).toEqual(["DONE", "FAILED", "DONE"]);
    expect(after[1].error).toBe("boom");
    expect(after[0].finishedAt).toBeInstanceOf(Date);
  });

  // During a deploy the old and the new version of the site run side by side on the same database.
  // The old one must not take (and fail) a job type only the new one knows.
  test("a job this process has no handler for stays queued for a version that has one", async () => {
    let ran = 0;
    registerHandler("test-known", async () => {
      ran += 1;
    });
    const unknown = await enqueue("no-such-type", {});
    const known = await enqueue("test-known", {});
    await runPendingJobs();
    expect((await db.job.findUniqueOrThrow({ where: { id: unknown.id } })).status).toBe("QUEUED");
    expect((await db.job.findUniqueOrThrow({ where: { id: known.id } })).status).toBe("DONE");
    expect(ran).toBe(1);
  });

  test("a job another process claimed first is not run twice", async () => {
    let ran = 0;
    registerHandler("test-claimed", async () => {
      ran += 1;
    });
    const job = await enqueue("test-claimed", {});
    // The other process claims the job between our lookup and our claim.
    const findFirst = db.job.findFirst.bind(db.job);
    const spy = vi.spyOn(db.job, "findFirst").mockImplementationOnce((async (args: Parameters<typeof findFirst>[0]) => {
      const found = await findFirst(args);
      await db.job.update({ where: { id: job.id }, data: { status: "RUNNING", startedAt: new Date() } });
      return found;
    }) as unknown as typeof db.job.findFirst);
    await runPendingJobs();
    spy.mockRestore();
    expect(ran).toBe(0);
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("RUNNING");
  });

  test("a job left RUNNING by a previous process is run again after recovery", async () => {
    let ran = 0;
    registerHandler("test-recover", async () => {
      ran += 1;
    });
    const job = await db.job.create({ data: { type: "test-recover", payload: "{}", status: "RUNNING", startedAt: new Date() } });
    await runPendingJobs();
    expect(ran).toBe(0);
    await recoverStaleJobs();
    await runPendingJobs();
    expect(ran).toBe(1);
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("DONE");
  });
});

describe("saveDocumentPage", () => {
  test("remembers the last page per student and overwrites it", async () => {
    const { resource } = await pptxResource();
    const a = await makeUser();
    const b = await makeUser();
    await saveDocumentPage(a, resource.id, 4);
    await saveDocumentPage(a, resource.id, 9);
    await saveDocumentPage(b, resource.id, 2);
    const rows = await db.documentPosition.findMany({ where: { resourceId: resource.id }, orderBy: { page: "asc" } });
    expect(rows.map((r) => [r.userId, r.page])).toEqual([[b.id, 2], [a.id, 9]]);
  });

  test("rejects a page below 1 and a resource the student cannot see", async () => {
    const { resource, lecture } = await pptxResource();
    const student = await makeUser();
    await expect(saveDocumentPage(student, resource.id, 0)).rejects.toThrow();
    await db.lecture.update({ where: { id: lecture.id }, data: { published: false } });
    await expect(saveDocumentPage(student, resource.id, 3)).rejects.toThrow();
  });
});
