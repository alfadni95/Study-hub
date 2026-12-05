import { ValidationError } from "../errors";
import { z } from "zod";
import type { Assignment, User } from "@/generated/prisma/client";
import { db } from "../db";
import { deleteStoredFiles } from "../files";
import { isAdmin } from "../permissions";
import { NotFoundError, assertCanManage, canManage, httpUrl } from "./content";

type Actor = Pick<User, "id" | "role">;

const assignmentInput = z.object({
  id: z.string().optional(),
  courseId: z.string().min(1),
  lectureId: z.string().nullable().optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).optional(),
  dueAt: z.date(),
  submitUrl: z.union([z.literal(""), httpUrl]).nullable().optional(),
  published: z.boolean(),
});

export async function saveAssignment(actor: Actor, input: z.input<typeof assignmentInput>): Promise<Assignment> {
  const { id, ...data } = assignmentInput.parse(input);
  await assertCanManage(actor, data.courseId);
  if (data.lectureId) {
    const lecture = await db.lecture.findUnique({ where: { id: data.lectureId } });
    if (!lecture || lecture.courseId !== data.courseId) throw new ValidationError("The related lecture is not part of this course.");
  }
  const fields = {
    ...data,
    lectureId: data.lectureId || null,
    description: data.description || null,
    submitUrl: data.submitUrl || null,
  };
  if (!id) return db.assignment.create({ data: fields });
  const existing = await db.assignment.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError();
  await assertCanManage(actor, existing.courseId);
  return db.assignment.update({ where: { id }, data: fields });
}

export async function assignmentForEdit(actor: Actor, assignmentId: string) {
  const assignment = await db.assignment.findUnique({
    where: { id: assignmentId },
    include: { attachments: { include: { file: true } }, course: true },
  });
  if (!assignment) throw new NotFoundError();
  await assertCanManage(actor, assignment.courseId);
  return assignment;
}

export async function deleteAssignment(actor: Actor, assignmentId: string): Promise<Assignment> {
  const assignment = await assignmentForEdit(actor, assignmentId);
  await db.assignment.delete({ where: { id: assignmentId } });
  await deleteStoredFiles(assignment.attachments.map((a) => a.fileId));
  return assignment;
}

export async function deleteAttachment(actor: Actor, assignmentId: string, fileId: string): Promise<void> {
  await assignmentForEdit(actor, assignmentId);
  const { count } = await db.assignmentAttachment.deleteMany({ where: { assignmentId, fileId } });
  if (count > 0) await deleteStoredFiles([fileId]);
}

/** Assignments the user may see, soonest first, each with the user's own "done" mark. */
export async function listAssignments(user: Actor, filter: { courseId?: string; courseIds?: string[]; lectureId?: string } = {}) {
  const managed = isAdmin(user)
    ? null // everything
    : (await db.courseInstructor.findMany({ where: { userId: user.id }, select: { courseId: true } })).map((r) => r.courseId);
  const rows = await db.assignment.findMany({
    where: {
      ...(filter.courseId ? { courseId: filter.courseId } : {}),
      ...(filter.courseIds ? { courseId: { in: filter.courseIds } } : {}),
      ...(filter.lectureId ? { lectureId: filter.lectureId } : {}),
      ...(managed === null ? {} : { OR: [{ published: true }, { courseId: { in: managed } }] }),
    },
    orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }],
    include: {
      course: { select: { id: true, code: true, title: true } },
      lecture: { select: { id: true, number: true, title: true, published: true } },
      attachments: { include: { file: { select: { id: true, originalName: true, mime: true, size: true } } } },
      done: { where: { userId: user.id } },
    },
  });
  return rows.map(({ done, ...assignment }) => ({ ...assignment, isDone: done.length > 0 }));
}

export type AssignmentView = Awaited<ReturnType<typeof listAssignments>>[number];

export async function toggleAssignmentDone(user: Actor, assignmentId: string): Promise<boolean> {
  const assignment = await db.assignment.findUnique({ where: { id: assignmentId } });
  if (!assignment || (!assignment.published && !(await canManage(user, assignment.courseId)))) throw new NotFoundError();
  const key = { userId_assignmentId: { userId: user.id, assignmentId } };
  if (await db.assignmentDone.findUnique({ where: key })) {
    await db.assignmentDone.delete({ where: key });
    return false;
  }
  await db.assignmentDone.create({ data: { userId: user.id, assignmentId } });
  return true;
}
