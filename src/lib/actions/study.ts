"use server";

import { requireUser } from "../auth";
import * as study from "../services/study";

export async function saveDocumentPage(resourceId: string, page: number): Promise<void> {
  try {
    await study.saveDocumentPage(await requireUser(), resourceId, page);
  } catch {
    // Losing a reading position is not worth an error on screen.
  }
}
