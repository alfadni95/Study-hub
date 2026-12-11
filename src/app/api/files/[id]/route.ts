import fs from "node:fs";
import { Readable } from "node:stream";
import { userFromRequest } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseRange, storedPath } from "@/lib/files";
import { canManage } from "@/lib/services/content";

export const dynamic = "force-dynamic";

/** A file is visible when it is a course file, or belongs to a lecture (material, infographic), assignment or discussion post the user is allowed to see. */
async function visibleTo(user: { id: string; role: string }, fileId: string): Promise<boolean> {
  const resources = await db.resource.findMany({
    where: { OR: [{ fileId }, { pdfFileId: fileId }, { videoFileId: fileId }, { posterFileId: fileId }] },
    select: { courseId: true, lecture: { select: { published: true, courseId: true } } },
  });
  for (const { courseId, lecture } of resources) {
    if (courseId) return true; // course files have no draft state: every logged-in user may read them
    if (lecture && (lecture.published || (await canManage(user, lecture.courseId)))) return true;
  }
  const attachments = await db.assignmentAttachment.findMany({
    where: { fileId },
    select: { assignment: { select: { published: true, courseId: true } } },
  });
  for (const { assignment } of attachments) {
    if (assignment.published || (await canManage(user, assignment.courseId))) return true;
  }
  const pack = await db.studyPack.findFirst({ where: { infographicFileId: fileId }, select: { lecture: { select: { published: true, courseId: true } } } });
  if (pack && (pack.lecture.published || (await canManage(user, pack.lecture.courseId)))) return true;
  const post = await db.post.findFirst({ where: { imageFileId: fileId }, select: { lecture: { select: { published: true, courseId: true } } } });
  if (post && (post.lecture.published || (await canManage(user, post.lecture.courseId)))) return true;
  return false;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await userFromRequest(request);
  if (!user) return new Response(null, { status: 401 });

  const { id } = await params;
  const file = await db.storedFile.findUnique({ where: { id } });
  if (!file || !(await visibleTo(user, file.id))) return new Response(null, { status: 404 });

  const filePath = storedPath(file);
  const stat = await fs.promises.stat(filePath).catch(() => null);
  if (!stat) return new Response(null, { status: 404 });

  // A stored file never changes (a new upload gets a new id), so its id is its version.
  const etag = `"${file.id}"`;
  const known = (request.headers.get("if-none-match") ?? "").split(",").map((v) => v.trim().replace(/^W\//, ""));
  if (known.includes(etag)) return new Response(null, { status: 304, headers: { "Cache-Control": "private, no-cache", ETag: etag } });

  const download = new URL(request.url).searchParams.get("download") === "1";
  const headers = new Headers({
    "Content-Type": file.mime,
    "Accept-Ranges": "bytes",
    // The browser may keep the file but must ask before reusing it, so the login and access checks
    // above run every time; an unchanged file is then confirmed with 304 and a few bytes.
    "Cache-Control": "private, no-cache",
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(file.originalName)}`,
  });

  const range = parseRange(request.headers.get("range"), stat.size);
  if (range === "invalid") {
    headers.set("Content-Range", `bytes */${stat.size}`);
    return new Response(null, { status: 416, headers });
  }
  const start = range?.start ?? 0;
  const end = range?.end ?? stat.size - 1;
  headers.set("Content-Length", String(stat.size === 0 ? 0 : end - start + 1));
  if (range) headers.set("Content-Range", `bytes ${start}-${end}/${stat.size}`);
  if (stat.size === 0) return new Response(null, { status: 200, headers });

  const body = Readable.toWeb(fs.createReadStream(filePath, { start, end })) as ReadableStream;
  return new Response(body, { status: range ? 206 : 200, headers });
}
