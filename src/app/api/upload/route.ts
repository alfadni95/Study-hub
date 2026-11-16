import path from "node:path";
import { Readable } from "node:stream";
import busboy from "busboy";
import { bodyChunks } from "@/lib/api";
import { sameOrigin, userFromRequest } from "@/lib/auth";
import { db } from "@/lib/db";
import { FileRejectedError, FileTooLargeError, deleteStoredFiles, maxUploadBytes, storeUpload, type FileKind } from "@/lib/files";
import { enqueue } from "@/lib/jobs";
import { canManage, nextPosition } from "@/lib/services/content";

export const dynamic = "force-dynamic";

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

/**
 * POST /api/upload?lectureId=…      adds lecture material (PDF, PowerPoint, audio)
 * POST /api/upload?assignmentId=…   adds assignment attachments (PDF, PowerPoint, image)
 */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return status(403, "bad origin");
  const user = await userFromRequest(request);
  if (!user) return status(401, "not logged in");

  const query = new URL(request.url).searchParams;
  const lectureId = query.get("lectureId");
  const assignmentId = query.get("assignmentId");
  // Exactly one target: permission is checked for that target and files go only there.
  if (Boolean(lectureId) === Boolean(assignmentId)) return status(400, "name either a lecture or an assignment");
  const target = lectureId
    ? await db.lecture.findUnique({ where: { id: lectureId }, select: { courseId: true } })
    : await db.assignment.findUnique({ where: { id: assignmentId! }, select: { courseId: true } });
  if (!target) return status(404, "not found");
  if (!(await canManage(user, target.courseId))) return status(403, "forbidden");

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
  const accepted = (file: Stored) => (lectureId ? LECTURE_KINDS[file.kind] !== null : ATTACHMENT_KINDS.includes(file.kind));
  if (!files.every(accepted)) {
    await deleteStoredFiles(files.map((f) => f.id));
    return status(415, "file type not accepted");
  }

  for (const file of files) {
    if (assignmentId) {
      await db.assignmentAttachment.create({ data: { assignmentId, fileId: file.id } });
      continue;
    }
    const needsConversion = file.kind === "ppt" || file.kind === "pptx";
    const resource = await db.resource.create({
      data: {
        lectureId: lectureId!,
        kind: LECTURE_KINDS[file.kind]!,
        label: path.parse(file.originalName).name,
        position: await nextPosition(lectureId!),
        fileId: file.id,
        pdfFileId: file.kind === "pdf" ? file.id : null,
        status: needsConversion ? "PROCESSING" : "READY",
      },
    });
    if (needsConversion) await enqueue("convert-pptx", { resourceId: resource.id });
  }
  return Response.json({ ok: true, count: files.length });
}
