"use server";

import { revalidatePath } from "next/cache";
import { rateLimit, requireUser } from "../auth";
import * as packs from "../services/packs";
import * as tokens from "../services/tokens";
import { type ActionState, run, str } from "./helpers";

export async function saveQuizAttempt(lectureId: string, answers: Record<string, number>) {
  try {
    return await packs.saveQuizAttempt(await requireUser(), lectureId, answers);
  } catch {
    return null; // the score is still shown; it just was not saved
  }
}

export async function reviewCard(lectureId: string, cardId: string, answer: "again" | "good"): Promise<void> {
  try {
    await packs.reviewCard(await requireUser(), lectureId, cardId, answer);
  } catch {
    // studying continues even if this one answer could not be saved
  }
}

export async function reportError(input: { lectureId: string; part: (typeof packs.REPORT_PARTS)[number]; itemId?: string | null; message: string }): Promise<ActionState> {
  return run(async () => {
    const user = await requireUser();
    if (!rateLimit(`report:${user.id}`, 20, 3_600_000)) return { error: "tooManyReports" };
    await packs.createReport(user, input);
  });
}

export async function resolveReport(formData: FormData): Promise<void> {
  await packs.resolveReport(await requireUser(), str(formData, "id"), {
    status: str(formData, "status") === "DISMISSED" ? "DISMISSED" : "RESOLVED",
    resolution: str(formData, "resolution"),
  });
  revalidatePath("/manage/reports");
}

export async function createApiToken(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async () => {
    const { token } = await tokens.createApiToken(await requireUser(), str(formData, "name"));
    revalidatePath("/admin/tokens");
    return { ok: true, data: { token } };
  });
}

export async function revokeApiToken(formData: FormData): Promise<void> {
  await tokens.revokeApiToken(await requireUser(), str(formData, "id"));
  revalidatePath("/admin/tokens");
}

export async function setPackPending(formData: FormData): Promise<void> {
  await packs.setPackStatus(await requireUser(), str(formData, "lectureId"), str(formData, "status") === "NONE" ? "NONE" : "PENDING");
  revalidatePath("/", "layout");
}

/** A board, mind map, quiz or flashcards pasted in the lecture's management page. */
export async function savePastedPart(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async () => {
    const lectureId = str(formData, "lectureId");
    try {
      await packs.savePastedPart(await requireUser(), lectureId, str(formData, "part") as packs.PastePart, str(formData, "text"));
    } catch (error) {
      if (error instanceof packs.PackInvalidError) return { error: "packInvalid", data: { problems: error.errors.join("\n") } };
      throw error;
    }
    revalidatePath(`/lectures/${lectureId}`);
    revalidatePath(`/manage/lectures/${lectureId}`);
    return { ok: true };
  });
}

/** Removes a lecture's infographic image from its management page. */
export async function removeInfographic(formData: FormData): Promise<void> {
  const lectureId = str(formData, "lectureId");
  await packs.deleteInfographic(await requireUser(), lectureId);
  revalidatePath(`/lectures/${lectureId}`);
  revalidatePath(`/manage/lectures/${lectureId}`);
}

/** Removes a lecture's board, mind map, quiz or flashcards from its management page. */
export async function deletePastedPart(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async () => {
    const lectureId = str(formData, "lectureId");
    await packs.deletePackPart(await requireUser(), lectureId, str(formData, "part") as packs.PastePart);
    revalidatePath(`/lectures/${lectureId}`);
    revalidatePath(`/manage/lectures/${lectureId}`);
    return { ok: true };
  });
}
