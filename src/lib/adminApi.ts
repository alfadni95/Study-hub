import fs from "node:fs";
import { Readable } from "node:stream";
import { z } from "zod";
import type { User } from "@/generated/prisma/client";
import { errorResponse, json } from "@/lib/api";
import { parseDueTime, parseRiyadhDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { storedPath } from "@/lib/files";
import { storageSummary } from "@/lib/services/admin";
import * as assignments from "@/lib/services/assignments";
import { handleFileUpload } from "@/lib/services/attach";
import * as content from "@/lib/services/content";
import * as packs from "@/lib/services/packs";
import * as slides from "@/lib/services/slides";

// The admin API, used by tools/hub, Claude Code and Gemini CLI over HTTP (src/app/api/admin/v1) and by
// the MCP server (src/app/api/mcp) directly. The caller has already identified `user` from an API token.
//
//   GET  courses                          POST courses
//   GET  courses/:idOrCode/lectures
//   GET|POST courses/:idOrCode/files      (course files; POST takes a multipart file, or JSON { label, url })
//   DELETE courses/:idOrCode/files/:resourceId
//   POST lectures                         GET|PATCH lectures/:id
//   POST lectures/:id/resources           (multipart file, or JSON { label, url } for a link)
//   GET  lectures/:id/document            (the lecture's slides as PDF; ?resourceId= to choose)
//   GET|PUT|PATCH lectures/:id/pack       (?dryRun=1 only validates; PATCH replaces single parts)
//   PUT|DELETE lectures/:id/infographic   (multipart image: PNG, JPEG or WebP, at most 8 MB)
//   GET  pending
//   GET  assignments?course=              POST assignments      PATCH assignments/:id
//   POST assignments/:id/attachments      (multipart file)
//   GET  reports?status=OPEN              POST reports/:id/resolve
//   GET  storage

class NotFound extends Error {}
class BadRequest extends Error {}

async function courseByIdOrCode(value: string) {
  const course = (await db.course.findUnique({ where: { id: value } })) ?? (await db.course.findFirst({ where: { code: { equals: value } } }));
  if (!course) throw new content.NotFoundError();
  return course;
}


async function lectureDetail(id: string) {
  const lecture = await db.lecture.findUnique({
    where: { id },
    include: { course: { select: { id: true, code: true, title: true } }, resources: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] } },
  });
  if (!lecture) throw new content.NotFoundError();
  return {
    id: lecture.id,
    number: lecture.number,
    title: lecture.title,
    date: lecture.date,
    published: lecture.published,
    packStatus: lecture.packStatus,
    packError: lecture.packError,
    course: lecture.course,
    resources: lecture.resources.map((r) => ({
      id: r.id, kind: r.kind, label: r.label, status: r.status, error: r.error, progress: r.progress, url: r.url, hasPdf: Boolean(r.pdfFileId),
    })),
  };
}

const assignmentView = (a: { id: string; courseId: string; lectureId: string | null; title: string; description: string | null; dueAt: Date; submitUrl: string | null; published: boolean }) => ({
  id: a.id, courseId: a.courseId, lectureId: a.lectureId, title: a.title, description: a.description, dueAt: a.dueAt.toISOString(), submitUrl: a.submitUrl, published: a.published,
});

const lectureCreate = z.object({
  course: z.string().min(1),
  title: z.string().min(1),
  number: z.number().int().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  published: z.boolean().optional(),
  generatePack: z.boolean().optional(),
});
const lecturePatch = z.object({
  title: z.string().min(1).optional(),
  number: z.number().int().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  published: z.boolean().optional(),
  packStatus: z.enum(["PENDING", "NONE"]).optional(),
});
const assignmentCreate = z.object({
  course: z.string().min(1),
  title: z.string().min(1),
  dueAt: z.string(),
  description: z.string().optional(),
  submitUrl: z.string().optional(),
  lectureId: z.string().nullable().optional(),
  published: z.boolean().optional(),
});
const assignmentPatch = assignmentCreate.omit({ course: true }).partial();

async function handle(method: string, path: string[], request: Request, user: User): Promise<Response> {
  const [root, id, sub, action] = path;
  const query = new URL(request.url).searchParams;
  const body = async () => request.json().catch(() => { throw new BadRequest("the request body must be JSON"); });
  const isMultipart = (request.headers.get("content-type") ?? "").startsWith("multipart/form-data");

  if (root === "courses" && path.length === 1) {
    if (method === "GET") {
      const courses = await db.course.findMany({ orderBy: [{ position: "asc" }, { code: "asc" }], include: { _count: { select: { lectures: true } } } });
      return json(200, courses.map((c) => ({ id: c.id, code: c.code, title: c.title, lectures: c._count.lectures })));
    }
    if (method === "POST") {
      const course = await content.saveCourse(user, z.object({ code: z.string(), title: z.string(), description: z.string().optional() }).parse(await body()));
      return json(200, { id: course.id, code: course.code, title: course.title });
    }
  }

  if (root === "courses" && sub === "files") {
    const course = await courseByIdOrCode(id);
    if (path.length === 3 && method === "GET") {
      const files = await content.listCourseFiles(course.id);
      return json(200, files.map((f) => ({ id: f.id, kind: f.kind, label: f.label, url: f.url, status: f.status })));
    }
    if (path.length === 3 && method === "POST") {
      if (isMultipart) return handleFileUpload(user, request, { courseId: course.id });
      const link = await content.addCourseLink(user, course.id, z.object({ label: z.string(), url: z.string() }).parse(await body()));
      return json(200, { id: link.id });
    }
    if (path.length === 4 && method === "DELETE") {
      // Only a file of this course: a resource id from elsewhere is "not found" here.
      const file = await db.resource.findFirst({ where: { id: action, courseId: course.id }, select: { id: true } });
      if (!file) throw new NotFound();
      await content.deleteResource(user, file.id);
      return json(200, { ok: true });
    }
  }

  if (root === "courses" && sub === "lectures" && path.length === 3 && method === "GET") {
    const course = await courseByIdOrCode(id);
    const lectures = await db.lecture.findMany({ where: { courseId: course.id }, orderBy: [{ number: "asc" }, { createdAt: "asc" }] });
    return json(200, lectures.map((l) => ({ id: l.id, number: l.number, title: l.title, published: l.published, packStatus: l.packStatus })));
  }

  if (root === "lectures" && path.length === 1 && method === "POST") {
    const data = lectureCreate.parse(await body());
    const course = await courseByIdOrCode(data.course);
    const last = await db.lecture.findFirst({ where: { courseId: course.id }, orderBy: { number: "desc" } });
    const lecture = await content.saveLecture(user, {
      courseId: course.id,
      number: data.number ?? (last?.number ?? 0) + 1,
      title: data.title,
      date: data.date ? parseRiyadhDate(data.date) : null,
      published: data.published ?? true,
    });
    if (data.generatePack) await packs.setPackStatus(user, lecture.id, "PENDING");
    return json(200, await lectureDetail(lecture.id));
  }

  if (root === "lectures" && path.length === 2) {
    if (method === "GET") return json(200, await lectureDetail(id));
    if (method === "PATCH") {
      const data = lecturePatch.parse(await body());
      const current = await db.lecture.findUnique({ where: { id } });
      if (!current) throw new content.NotFoundError();
      await content.saveLecture(user, {
        id,
        courseId: current.courseId,
        number: data.number ?? current.number,
        title: data.title ?? current.title,
        date: data.date === undefined ? current.date : data.date ? parseRiyadhDate(data.date) : null,
        published: data.published ?? current.published,
      });
      if (data.packStatus) await packs.setPackStatus(user, id, data.packStatus);
      return json(200, await lectureDetail(id));
    }
  }

  if (root === "lectures" && sub === "resources" && path.length === 3 && method === "POST") {
    if (isMultipart) return handleFileUpload(user, request, { lectureId: id });
    const link = await content.addLinkResource(user, id, z.object({ label: z.string(), url: z.string() }).parse(await body()));
    return json(200, { id: link.id });
  }

  if (root === "lectures" && sub === "document" && path.length === 3 && method === "GET") {
    const { resource, pdf } = await slides.lectureDocument(user, id, query.get("resourceId"));
    return new Response(Readable.toWeb(fs.createReadStream(storedPath(pdf))) as ReadableStream, {
      headers: { "Content-Type": "application/pdf", "Content-Length": String(pdf.size), "X-Resource-Id": resource.id },
    });
  }

  if (root === "lectures" && sub === "pack" && path.length === 3) {
    if (method === "GET") return json(200, await packs.getPackRaw(user, id));
    if (method === "PUT" || method === "PATCH") {
      const dryRun = query.get("dryRun") === "1";
      const input = await request.json().catch(() => null);
      await packs.putPack(user, id, input, { partial: method === "PATCH", dryRun });
      if (dryRun) return json(200, { ok: true, dryRun: true });
      const lecture = await db.lecture.findUniqueOrThrow({ where: { id }, select: { packStatus: true } });
      return json(200, { ok: true, packStatus: lecture.packStatus });
    }
  }

  if (root === "lectures" && sub === "infographic" && path.length === 3) {
    if (method === "PUT") return handleFileUpload(user, request, { infographicFor: id });
    if (method === "DELETE") {
      await packs.deleteInfographic(user, id);
      return json(200, { ok: true });
    }
  }

  if (root === "pending" && path.length === 1 && method === "GET") return json(200, await packs.pendingLectures(user));

  if (root === "assignments" && path.length === 1) {
    if (method === "GET") {
      const course = query.get("course") ? await courseByIdOrCode(query.get("course")!) : null;
      const list = await assignments.listAssignments(user, course ? { courseId: course.id } : {});
      return json(200, list.map((a) => ({ ...assignmentView(a), course: a.course.code, attachments: a.attachments.map((x) => x.file.originalName) })));
    }
    if (method === "POST") {
      const data = assignmentCreate.parse(await body());
      const course = await courseByIdOrCode(data.course);
      const created = await assignments.saveAssignment(user, {
        courseId: course.id, title: data.title, dueAt: parseDueTime(data.dueAt), description: data.description, submitUrl: data.submitUrl ?? "",
        lectureId: data.lectureId ?? null, published: data.published ?? true,
      });
      return json(200, assignmentView(created));
    }
  }

  if (root === "assignments" && path.length === 2 && method === "PATCH") {
    const data = assignmentPatch.parse(await body());
    const current = await db.assignment.findUnique({ where: { id } });
    if (!current) throw new content.NotFoundError();
    const updated = await assignments.saveAssignment(user, {
      id,
      courseId: current.courseId,
      title: data.title ?? current.title,
      dueAt: data.dueAt ? parseDueTime(data.dueAt) : current.dueAt,
      description: data.description ?? current.description ?? undefined,
      submitUrl: data.submitUrl ?? current.submitUrl ?? "",
      lectureId: data.lectureId === undefined ? current.lectureId : data.lectureId,
      published: data.published ?? current.published,
    });
    return json(200, assignmentView(updated));
  }

  if (root === "assignments" && sub === "attachments" && path.length === 3 && method === "POST") return handleFileUpload(user, request, { assignmentId: id });

  if (root === "reports" && path.length === 1 && method === "GET") {
    const status = z.enum(["OPEN", "RESOLVED", "DISMISSED", "ALL"]).parse(query.get("status") ?? "OPEN");
    const reports = await packs.listReports(user, status);
    return json(200, reports.map((r) => ({
      id: r.id, part: r.part, itemId: r.itemId, excerpt: r.excerpt, message: r.message, status: r.status, resolution: r.resolution,
      createdAt: r.createdAt.toISOString(), reportedBy: r.user.name,
      lecture: { id: r.lecture.id, number: r.lecture.number, title: r.lecture.title, course: r.lecture.course.code },
    })));
  }

  if (root === "reports" && sub === "resolve" && path.length === 3 && method === "POST") {
    await packs.resolveReport(user, id, await body());
    return json(200, { ok: true });
  }

  if (root === "storage" && path.length === 1 && method === "GET") return json(200, await storageSummary());

  throw new NotFound();
}

/** Runs one admin API call as `user` and turns errors into JSON responses. */
export async function adminApi(user: User, method: string, path: string[], request: Request): Promise<Response> {
  try {
    return await handle(method, path, request, user);
  } catch (error) {
    if (error instanceof NotFound) return json(404, { error: "not found" });
    if (error instanceof BadRequest) return json(400, { error: error.message });
    if (error instanceof slides.SlidesUnavailableError) return json(error.processing ? 409 : 404, { error: error.message });
    if (error instanceof packs.PackInvalidError) return json(422, { error: "The study pack was rejected.", problems: error.errors });
    return errorResponse(error);
  }
}
