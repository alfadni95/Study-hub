import { z } from "zod";
import type { Note, User } from "@/generated/prisma/client";
import { clock } from "../clock";
import { db } from "../db";
import { indexNote, removeFromIndex } from "../search";
import { NotFoundError, canManage, getLecture } from "./content";

// Notes are private: every query here is limited to the owner's own notes.

type Actor = Pick<User, "id" | "role">;

const text = z.string().trim().min(1).max(5000);
const noteInput = z.object({
  lectureId: z.string().min(1),
  resourceId: z.string().nullable().optional(),
  timeSec: z.number().min(0).finite().nullable().optional(),
  page: z.number().int().min(1).nullable().optional(),
  text,
});

export async function addNote(user: Actor, input: z.input<typeof noteInput>): Promise<Note> {
  const data = noteInput.parse(input);
  if (!(await getLecture(data.lectureId, user))) throw new NotFoundError();
  if (data.resourceId) {
    const resource = await db.resource.findUnique({ where: { id: data.resourceId }, select: { lectureId: true } });
    if (resource?.lectureId !== data.lectureId) throw new NotFoundError();
  }
  const note = await db.note.create({
    data: {
      userId: user.id,
      lectureId: data.lectureId,
      resourceId: data.resourceId ?? null,
      timeSec: data.resourceId ? (data.timeSec ?? null) : null,
      page: data.resourceId ? (data.page ?? null) : null,
      text: data.text,
    },
  });
  await indexNote(note.id);
  return note;
}

async function ownNote(user: Actor, id: string): Promise<Note> {
  const note = await db.note.findUnique({ where: { id } });
  if (!note || note.userId !== user.id) throw new NotFoundError();
  return note;
}

export async function updateNote(user: Actor, id: string, newText: string): Promise<Note> {
  await ownNote(user, id);
  const note = await db.note.update({ where: { id }, data: { text: text.parse(newText) } });
  await indexNote(id);
  return note;
}

export async function deleteNote(user: Actor, id: string): Promise<void> {
  await ownNote(user, id);
  await db.note.delete({ where: { id } });
  await removeFromIndex("note", id);
}

type Listed = Note & { resource: { label: string; kind: string; position: number } | null };

/** In the order of the lecture: recording notes by time, then document notes by page, then the rest. */
function inLectureOrder(notes: Listed[]): Listed[] {
  const group = (n: Listed) => (n.timeSec !== null ? 0 : n.page !== null ? 1 : 2);
  return [...notes].sort(
    (a, b) =>
      group(a) - group(b) ||
      (a.resource?.position ?? 0) - (b.resource?.position ?? 0) ||
      (a.timeSec ?? 0) - (b.timeSec ?? 0) ||
      (a.page ?? 0) - (b.page ?? 0) ||
      a.createdAt.getTime() - b.createdAt.getTime(),
  );
}

const withResource = { resource: { select: { label: true, kind: true, position: true } } };

export async function listNotes(user: Actor, lectureId: string): Promise<Listed[]> {
  return inLectureOrder(await db.note.findMany({ where: { userId: user.id, lectureId }, include: withResource }));
}

/** The user's own notes for one lecture or a whole course, as a Markdown document. */
export async function exportNotes(user: Actor, scope: { lectureId: string } | { courseId: string }): Promise<string> {
  const courseId =
    "courseId" in scope ? scope.courseId : (await db.lecture.findUnique({ where: { id: scope.lectureId }, select: { courseId: true } }))?.courseId;
  const course = courseId ? await db.course.findUnique({ where: { id: courseId } }) : null;
  if (!course) throw new NotFoundError();
  const staff = await canManage(user, course.id);
  const lectures = await db.lecture.findMany({
    where: {
      courseId: course.id,
      ...("lectureId" in scope ? { id: scope.lectureId } : {}),
      ...(staff ? {} : { published: true }),
      notes: { some: { userId: user.id } },
    },
    orderBy: [{ number: "asc" }, { createdAt: "asc" }],
    include: { notes: { where: { userId: user.id }, include: withResource } },
  });
  const lines = [`# ${course.code} — ${course.title}`, ""];
  for (const lecture of lectures) {
    lines.push(`## ${lecture.number}. ${lecture.title}`, "");
    for (const note of inLectureOrder(lecture.notes)) {
      const anchor = note.timeSec !== null ? `[${clock(note.timeSec)}]` : note.page !== null ? `[p. ${note.page}]` : null;
      const body = note.text.split("\n").join("\n  ");
      lines.push(anchor ? `- **${anchor} ${note.resource?.label ?? ""}** — ${body}`.replace(" ** —", "** —") : `- ${body}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

/** A safe file name for the export. */
export async function exportFileName(scope: { lectureId: string } | { courseId: string }): Promise<string> {
  if ("lectureId" in scope) {
    const lecture = await db.lecture.findUnique({ where: { id: scope.lectureId }, include: { course: true } });
    return lecture ? `${lecture.course.code}-L${lecture.number}-notes.md` : "notes.md";
  }
  const course = await db.course.findUnique({ where: { id: scope.courseId } });
  return course ? `${course.code}-notes.md` : "notes.md";
}
