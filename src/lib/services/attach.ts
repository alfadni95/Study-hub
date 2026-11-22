import path from "node:path";
import { Readable } from "node:stream";
import busboy from "busboy";
import type { User } from "@/generated/prisma/client";
import { bodyChunks } from "../api";
import { db } from "../db";
import { FileRejectedError, FileTooLargeError, deleteStoredFiles, maxUploadBytes, storeUpload, type FileKind } from "../files";
import { enqueue } from "../jobs";
import { queuePdfOptimization } from "../pdfOptimize";
import { canManage, nextPosition } from "./content";

// Receiving ordinary (non-video) file uploads for a lecture, an assignment or a course ("course files").
// Used by the browser route (/api/upload) and by the admin API.

const status = (code: number, error: string) => Response.json({ error }, { status: code });

type Stored = Awaited<ReturnType<typeof storeUpload>>;

/** Reads the multipart body as a stream and stores every file part. */
function receiveFiles(request: Request): Promise<Stored[]> {
  return new Promise((resolve, reject) => {
    const parser = busboy({
      headers: { "content-type": request.headers.get("content-type") ?? "" },
      defParamCharset: "utf8",
      limits: { files: 20 },
    });
    const pending: Promise<Stored>[] = [];
    parser.on("file", (_field, stream, info) => {
      const task = storeUpload(stream, info.filename ?? "");
      task.catch(() => stream.resume()); // a rejected file is still read to its end
      pending.push(task);
    });
    parser.on("error", reject);
    parser.on("close", () => {
      Promise.allSettled(pending).then(async (results) => {
        const failed = results.find((r) => r.status === "rejected");
        const stored = results.filter((r) => r.status === "fulfilled").map((r) => r.value);
        if (failed) {
          await deleteStoredFiles(stored.map((f) => f.id));
          reject(failed.reason);
        } else resolve(stored);
      });
    });
    Readable.from(bodyChunks(request.body!)).on("error", reject).pipe(parser);
  });
}

const LECTURE_KINDS: Record<FileKind, "DOCUMENT" | "AUDIO" | null> = {
  pdf: "DOCUMENT", ppt: "DOCUMENT", pptx: "DOCUMENT", mp3: "AUDIO", m4a: "AUDIO", wav: "AUDIO", ogg: "AUDIO", image: null, video: null, // videos use the resumable upload
};

const ATTACHMENT_KINDS: FileKind[] = ["pdf", "ppt", "pptx", "image"];
const COURSE_FILE_KINDS: FileKind[] = ["pdf", "ppt", "pptx"];

/** Where uploaded files go: exactly one lecture, assignment or course. */
export type UploadTarget = { lectureId: string } | { assignmentId: string } | { courseId: string };

/** The target named in a query string (`lectureId`, `assignmentId` or `courseId`); null unless exactly one is given. */
export function uploadTarget(query: URLSearchParams): UploadTarget | null {
  const named = (["lectureId", "assignmentId", "courseId"] as const).filter((key) => query.get(key));
  if (named.length !== 1) return null;
  const key = named[0];
  const id = query.get(key)!;
  return key === "lectureId" ? { lectureId: id } : key === "assignmentId" ? { assignmentId: id } : { courseId: id };
}

async function targetCourseId(target: UploadTarget): Promise<string | null> {
  if ("lectureId" in target) return (await db.lecture.findUnique({ where: { id: target.lectureId }, select: { courseId: true } }))?.courseId ?? null;
  if ("assignmentId" in target) return (await db.assignment.findUnique({ where: { id: target.assignmentId }, select: { courseId: true } }))?.courseId ?? null;
  return (await db.course.findUnique({ where: { id: target.courseId }, select: { id: true } }))?.id ?? null;
}

function accepts(target: UploadTarget, kind: FileKind): boolean {
  if ("lectureId" in target) return LECTURE_KINDS[kind] !== null;
  if ("assignmentId" in target) return ATTACHMENT_KINDS.includes(kind);
  return COURSE_FILE_KINDS.includes(kind);
}

/**
 * Stores the files of a multipart request and attaches them to exactly one target:
 * a lecture (PDF, PowerPoint, audio), an assignment (PDF, PowerPoint, image) or a course (PDF, PowerPoint).
 * The caller has already identified `user`; permission for the target is checked here.
 */
export async function handleFileUpload(user: Pick<User, "id" | "role">, request: Request, target: UploadTarget | null): Promise<Response> {
  // Exactly one target: permission is checked for that target and files go only there.
  if (!target) return status(400, "name exactly one of a lecture, an assignment or a course");
  const courseId = await targetCourseId(target);
  if (!courseId) return status(404, "not found");
  if (!(await canManage(user, courseId))) return status(403, "forbidden");

  if (!request.body || !(request.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
    return status(400, "expected a file upload");
  }
  // Cheap early refusal; the real limit is enforced while streaming.
  if (Number(request.headers.get("content-length") ?? 0) > maxUploadBytes() + 1_000_000) return status(413, "too large");

  let files: Stored[];
  try {
    files = await receiveFiles(request);
  } catch (error) {
    if (error instanceof FileTooLargeError) return status(413, "too large");
    if (error instanceof FileRejectedError) return status(415, "file type not accepted");
    return status(400, "upload failed");
  }
  if (!files.every((file) => accepts(target, file.kind))) {
    await deleteStoredFiles(files.map((f) => f.id));
    return status(415, "file type not accepted");
  }

  for (const file of files) {
    if ("assignmentId" in target) {
      await db.assignmentAttachment.create({ data: { assignmentId: target.assignmentId, fileId: file.id } });
      continue;
    }
    const needsConversion = file.kind === "ppt" || file.kind === "pptx";
    const resource = await db.resource.create({
      data: {
        ...target,
        kind: LECTURE_KINDS[file.kind]!,
        label: path.parse(file.originalName).name,
        position: await nextPosition(target),
        fileId: file.id,
        pdfFileId: file.kind === "pdf" ? file.id : null,
        status: needsConversion ? "PROCESSING" : "READY",
      },
    });
    if (needsConversion) await enqueue("convert-pptx", { resourceId: resource.id });
    else if (file.kind === "pdf") await queuePdfOptimization(resource.id);
  }
  return Response.json({ ok: true, count: files.length });
}
