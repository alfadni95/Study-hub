import { z } from "zod";
import type { Course, Lecture, Resource, User } from "@/generated/prisma/client";
import { ForbiddenError } from "../auth";
import { db } from "../db";
import { deleteStoredFiles } from "../files";
import { canManageCourse, isAdmin } from "../permissions";
import { indexLecture, removeLecturesFromIndex } from "../search";
import { notifyNewLecture } from "./notifications";

export class NotFoundError extends Error {
  constructor() {
    super("Not found");
    this.name = "NotFoundError";
  }
}

type Actor = Pick<User, "id" | "role">;

// ---- permission helpers ----

async function instructorIds(courseId: string): Promise<string[]> {
  const rows = await db.courseInstructor.findMany({ where: { courseId }, select: { userId: true } });
  return rows.map((r) => r.userId);
}

export async function canManage(actor: Actor, courseId: string): Promise<boolean> {
  if (isAdmin(actor)) return true;
  if (actor.role !== "INSTRUCTOR") return false;
  return canManageCourse(actor, { instructorIds: await instructorIds(courseId) });
}

export async function assertCanManage(actor: Actor, courseId: string): Promise<void> {
  if (!(await canManage(actor, courseId))) throw new ForbiddenError();
}

/** Courses this person may edit (all for admins, taught ones for instructors). */
export async function manageableCourses(actor: Actor): Promise<Course[]> {
  if (actor.role === "STUDENT") return [];
  return db.course.findMany({
    where: isAdmin(actor) ? {} : { instructors: { some: { userId: actor.id } } },
    orderBy: [{ position: "asc" }, { code: "asc" }],
  });
}

// ---- courses ----

const courseInput = z.object({
  id: z.string().optional(),
  code: z.string().trim().min(1).max(20),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
});

export async function saveCourse(actor: Actor, input: z.input<typeof courseInput>): Promise<Course> {
  const { id, ...data } = courseInput.parse(input);
  const fields = { ...data, description: data.description || null };
  if (id) {
    await assertCanManage(actor, id);
    return db.course.update({ where: { id }, data: fields });
  }
  if (!isAdmin(actor)) throw new ForbiddenError();
  return db.course.create({ data: { ...fields, position: await db.course.count() } });
}

export async function deleteCourse(actor: Actor, courseId: string): Promise<void> {
  if (!isAdmin(actor)) throw new ForbiddenError();
  const resources = await db.resource.findMany({ where: { lecture: { courseId } }, select: { fileId: true, pdfFileId: true, videoFileId: true, posterFileId: true } });
  const attachments = await db.assignmentAttachment.findMany({ where: { assignment: { courseId } }, select: { fileId: true } });
  const posts = await db.post.findMany({ where: { lecture: { courseId }, imageFileId: { not: null } }, select: { imageFileId: true } });
  const lectures = await db.lecture.findMany({ where: { courseId }, select: { id: true } });
  await db.course.delete({ where: { id: courseId } });
  await removeLecturesFromIndex(lectures.map((l) => l.id));
  await deleteStoredFiles([
    ...resources.flatMap((r) => [r.fileId, r.pdfFileId, r.videoFileId, r.posterFileId]),
    ...attachments.map((a) => a.fileId),
    ...posts.map((p) => p.imageFileId),
  ]);
}

export async function setCourseInstructors(actor: Actor, courseId: string, userIds: string[]): Promise<void> {
  if (!isAdmin(actor)) throw new ForbiddenError();
  const valid = await db.user.findMany({ where: { id: { in: userIds }, role: "INSTRUCTOR" }, select: { id: true } });
  await db.$transaction([
    db.courseInstructor.deleteMany({ where: { courseId } }),
    ...valid.map((u) => db.courseInstructor.create({ data: { courseId, userId: u.id } })),
  ]);
}

// ---- lectures ----

const lectureInput = z.object({
  id: z.string().optional(),
  courseId: z.string().min(1),
  number: z.coerce.number().int().min(0).max(999),
  title: z.string().trim().min(1).max(200),
  date: z.date().nullable().optional(),
  published: z.boolean(),
});

export async function saveLecture(actor: Actor, input: z.input<typeof lectureInput>): Promise<Lecture> {
  const { id, ...data } = lectureInput.parse(input);
  await assertCanManage(actor, data.courseId);
  const fields = { ...data, date: data.date ?? null };
  if (!id) {
    const created = await db.lecture.create({ data: { ...fields, publishedAt: data.published ? new Date() : null } });
    await indexLecture(created.id);
    if (created.published) await notifyNewLecture(created.id, actor.id);
    return created;
  }
  const existing = await db.lecture.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError();
  await assertCanManage(actor, existing.courseId);
  const updated = await db.lecture.update({
    where: { id },
    data: { ...fields, publishedAt: existing.publishedAt ?? (data.published ? new Date() : null) },
  });
  await indexLecture(updated.id);
  // Only the first time a lecture becomes visible counts as "new".
  if (!existing.publishedAt && updated.publishedAt) await notifyNewLecture(updated.id, actor.id);
  return updated;
}

async function lectureForEdit(actor: Actor, lectureId: string): Promise<Lecture> {
  const lecture = await db.lecture.findUnique({ where: { id: lectureId } });
  if (!lecture) throw new NotFoundError();
  await assertCanManage(actor, lecture.courseId);
  return lecture;
}
export { lectureForEdit };

export async function deleteLecture(actor: Actor, lectureId: string): Promise<Lecture> {
  const lecture = await lectureForEdit(actor, lectureId);
  const resources = await db.resource.findMany({ where: { lectureId }, select: { fileId: true, pdfFileId: true, videoFileId: true, posterFileId: true } });
  const posts = await db.post.findMany({ where: { lectureId, imageFileId: { not: null } }, select: { imageFileId: true } });
  await db.lecture.delete({ where: { id: lectureId } });
  await removeLecturesFromIndex([lectureId]);
  await deleteStoredFiles([...resources.flatMap((r) => [r.fileId, r.pdfFileId, r.videoFileId, r.posterFileId]), ...posts.map((p) => p.imageFileId)]);
  return lecture;
}

/** Published lectures for everyone; drafts only for people who manage the course. */
export async function listLectures(courseId: string, user: Actor) {
  const staff = await canManage(user, courseId);
  return db.lecture.findMany({
    where: { courseId, ...(staff ? {} : { published: true }) },
    orderBy: [{ number: "asc" }, { createdAt: "asc" }],
    include: { resources: { select: { kind: true }, orderBy: { position: "asc" } }, done: { where: { userId: user.id } } },
  });
}

/** One lecture with its material, or null when it does not exist or is not visible to this user. */
export async function getLecture(lectureId: string, user: Actor) {
  const lecture = await db.lecture.findUnique({
    where: { id: lectureId },
    include: {
      course: true,
      resources: { orderBy: [{ position: "asc" }, { createdAt: "asc" }], include: { file: true, pdfFile: true } },
      done: { where: { userId: user.id } },
    },
  });
  if (!lecture) return null;
  const staff = await canManage(user, lecture.courseId);
  if (!lecture.published && !staff) return null;
  return { ...lecture, canManage: staff };
}

// ---- resources ----

export const httpUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => {
    try {
      return ["http:", "https:"].includes(new URL(value).protocol);
    } catch {
      return false;
    }
  }, "badUrl");

const linkInput = z.object({ label: z.string().trim().min(1).max(200), url: httpUrl });

async function nextPosition(lectureId: string): Promise<number> {
  const last = await db.resource.findFirst({ where: { lectureId }, orderBy: { position: "desc" } });
  return (last?.position ?? -1) + 1;
}
export { nextPosition };

export async function addLinkResource(actor: Actor, lectureId: string, input: z.input<typeof linkInput>): Promise<Resource> {
  await lectureForEdit(actor, lectureId);
  const data = linkInput.parse(input);
  return db.resource.create({ data: { lectureId, kind: "LINK", ...data, position: await nextPosition(lectureId) } });
}

export async function deleteResource(actor: Actor, resourceId: string): Promise<Resource> {
  const resource = await db.resource.findUnique({ where: { id: resourceId } });
  if (!resource?.lectureId) throw new NotFoundError();
  await lectureForEdit(actor, resource.lectureId);
  await db.resource.delete({ where: { id: resourceId } });
  await deleteStoredFiles([resource.fileId, resource.pdfFileId, resource.videoFileId, resource.posterFileId]);
  return resource;
}

export async function reorderResources(actor: Actor, lectureId: string, ids: string[]): Promise<void> {
  await lectureForEdit(actor, lectureId);
  await db.$transaction(
    ids.map((id, position) => db.resource.updateMany({ where: { id, lectureId }, data: { position } })),
  );
}

// ---- personal marks ----

export async function toggleMyCourse(user: Actor, courseId: string): Promise<boolean> {
  const key = { userId_courseId: { userId: user.id, courseId } };
  if (await db.userCourse.findUnique({ where: key })) {
    await db.userCourse.delete({ where: key });
    return false;
  }
  await db.userCourse.create({ data: { userId: user.id, courseId } });
  return true;
}

export async function toggleLectureDone(user: Actor, lectureId: string): Promise<boolean> {
  if (!(await getLecture(lectureId, user))) throw new NotFoundError();
  const key = { userId_lectureId: { userId: user.id, lectureId } };
  if (await db.lectureDone.findUnique({ where: key })) {
    await db.lectureDone.delete({ where: key });
    return false;
  }
  await db.lectureDone.create({ data: { userId: user.id, lectureId } });
  return true;
}
