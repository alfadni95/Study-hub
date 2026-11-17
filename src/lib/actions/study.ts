"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "../auth";
import * as notes from "../services/notes";
import { markAllRead } from "../services/notifications";
import * as study from "../services/study";
import { type ActionState, run } from "./helpers";

export async function saveDocumentPage(resourceId: string, page: number): Promise<void> {
  try {
    await study.saveDocumentPage(await requireUser(), resourceId, page);
  } catch {
    // Losing a reading position is not worth an error on screen.
  }
}

export async function setPlaybackSpeed(speed: number): Promise<void> {
  try {
    await study.setPlaybackSpeed(await requireUser(), speed);
  } catch {
    // The speed still applies on this page; it just is not remembered.
  }
}

type NoteInput = { lectureId: string; resourceId?: string | null; timeSec?: number | null; page?: number | null; text: string };

export async function addNote(input: NoteInput): Promise<ActionState> {
  return run(async () => {
    await notes.addNote(await requireUser(), input);
    revalidatePath(`/lectures/${input.lectureId}`);
  });
}

export async function updateNote(id: string, text: string, lectureId: string): Promise<ActionState> {
  return run(async () => {
    await notes.updateNote(await requireUser(), id, text);
    revalidatePath(`/lectures/${lectureId}`);
  });
}

export async function deleteNote(id: string, lectureId: string): Promise<ActionState> {
  return run(async () => {
    await notes.deleteNote(await requireUser(), id);
    revalidatePath(`/lectures/${lectureId}`);
  });
}

export async function markNotificationsRead(): Promise<void> {
  await markAllRead(await requireUser());
}
