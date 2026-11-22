"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "../auth";
import { parseRiyadhDate, parseRiyadhLocal } from "../dates";
import { db } from "../db";
import * as assignments from "../services/assignments";
import * as content from "../services/content";
import * as packs from "../services/packs";
import { startVideoMerge } from "../services/videoMerge";
import { type ActionState, run, str } from "./helpers";

export async function saveCourse(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async () => {
    const actor = await requireUser();
    const id = str(formData, "id") || undefined;
    const course = await content.saveCourse(actor, {
      id,
      code: str(formData, "code"),
      title: str(formData, "title"),
      description: str(formData, "description"),
    });
    if (actor.role === "ADMIN" && formData.has("instructorsShown")) {
      await content.setCourseInstructors(actor, course.id, formData.getAll("instructors").map(String));
    }
    revalidatePath("/", "layout");
    if (!id) redirect(`/manage/courses/${course.id}`);
  });
}

export async function deleteCourse(formData: FormData): Promise<void> {
  await content.deleteCourse(await requireUser(), str(formData, "id"));
  revalidatePath("/", "layout");
  redirect("/manage");
}

export async function saveLecture(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async () => {
    const actor = await requireUser();
    const id = str(formData, "id") || undefined;
    const date = str(formData, "date");
    const lecture = await content.saveLecture(actor, {
      id,
      courseId: str(formData, "courseId"),
      number: str(formData, "number") as unknown as number,
      title: str(formData, "title"),
      date: date ? parseRiyadhDate(date) : null,
      published: formData.get("published") === "on",
    });
    if (!id && formData.get("generatePack") === "on") await packs.setPackStatus(actor, lecture.id, "PENDING");
    revalidatePath("/", "layout");
    // The form uploads the chosen files next, then opens the lecture's manage page.
    return { ok: true, data: { lectureId: lecture.id, created: id ? "" : "1" } };
  });
}

export async function deleteLecture(formData: FormData): Promise<void> {
  const lecture = await content.deleteLecture(await requireUser(), str(formData, "id"));
  revalidatePath("/", "layout");
  redirect(`/manage/courses/${lecture.courseId}`);
}

export async function addLink(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async () => {
    const url = str(formData, "url");
    if (!/^https?:\/\//i.test(url.trim())) return { error: "badUrl" };
    const input = { label: str(formData, "label"), url };
    const courseId = str(formData, "courseId");
    if (courseId) await content.addCourseLink(await requireUser(), courseId, input);
    else await content.addLinkResource(await requireUser(), str(formData, "lectureId"), input);
    revalidatePath("/", "layout");
  });
}

export async function deleteResource(formData: FormData): Promise<void> {
  await content.deleteResource(await requireUser(), str(formData, "id"));
  revalidatePath("/", "layout");
}

/** Moves one resource of a lecture (`lectureId`) or a course (`courseId`) up or down by swapping it with its neighbour. */
export async function moveResource(formData: FormData): Promise<void> {
  const actor = await requireUser();
  const courseId = str(formData, "courseId");
  const owner: content.ResourceOwner = courseId ? { courseId } : { lectureId: str(formData, "lectureId") };
  const rows = await db.resource.findMany({ where: owner, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true } });
  const ids = rows.map((r) => r.id);
  const from = ids.indexOf(str(formData, "id"));
  const to = from + (str(formData, "direction") === "up" ? -1 : 1);
  if (from < 0 || to < 0 || to >= ids.length) return;
  [ids[from], ids[to]] = [ids[to], ids[from]];
  await content.reorderResources(actor, owner, ids);
  revalidatePath("/", "layout");
}

export async function toggleMyCourse(formData: FormData): Promise<void> {
  await content.toggleMyCourse(await requireUser(), str(formData, "courseId"));
  revalidatePath("/", "layout");
}

export async function toggleLectureDone(formData: FormData): Promise<void> {
  await content.toggleLectureDone(await requireUser(), str(formData, "lectureId"));
  revalidatePath("/", "layout");
}

// ---- assignments ----

export async function saveAssignment(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async () => {
    const actor = await requireUser();
    const id = str(formData, "id") || undefined;
    const submitUrl = str(formData, "submitUrl").trim();
    if (submitUrl && !/^https?:\/\//i.test(submitUrl)) return { error: "badUrl" };
    let dueAt: Date;
    try {
      dueAt = parseRiyadhLocal(str(formData, "dueAt"));
    } catch {
      return { error: "invalid" };
    }
    const assignment = await assignments.saveAssignment(actor, {
      id,
      courseId: str(formData, "courseId"),
      lectureId: str(formData, "lectureId") || null,
      title: str(formData, "title"),
      description: str(formData, "description"),
      dueAt,
      submitUrl,
      published: formData.get("published") === "on",
    });
    revalidatePath("/", "layout");
    if (!id) redirect(`/manage/assignments/${assignment.id}`);
  });
}

export async function deleteAssignment(formData: FormData): Promise<void> {
  const assignment = await assignments.deleteAssignment(await requireUser(), str(formData, "id"));
  revalidatePath("/", "layout");
  redirect(`/manage/courses/${assignment.courseId}`);
}

export async function deleteAttachment(formData: FormData): Promise<void> {
  await assignments.deleteAttachment(await requireUser(), str(formData, "assignmentId"), str(formData, "fileId"));
  revalidatePath("/", "layout");
}

export async function toggleAssignmentDone(formData: FormData): Promise<void> {
  await assignments.toggleAssignmentDone(await requireUser(), str(formData, "assignmentId"));
  revalidatePath("/", "layout");
}

/** "Merge the videos into one" on the lecture's management page. */
export async function mergeVideos(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async () => {
    const lectureId = str(formData, "lectureId");
    await startVideoMerge(await requireUser(), lectureId);
    revalidatePath(`/manage/lectures/${lectureId}`);
    revalidatePath(`/lectures/${lectureId}`);
  });
}
