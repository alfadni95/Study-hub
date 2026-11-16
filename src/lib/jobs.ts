import type { Job } from "@/generated/prisma/client";
import { db } from "./db";

/** Adds a background job; the runner (startJobRunner) picks jobs up one at a time. */
export function enqueue(type: string, payload: Record<string, string>): Promise<Job> {
  return db.job.create({ data: { type, payload: JSON.stringify(payload) } });
}
