import type { Job } from "@/generated/prisma/client";
import { db } from "./db";

// A tiny in-process job queue backed by the Job table. One job runs at a time.

type Handler = (payload: Record<string, string>) => Promise<void>;
const state = globalThis as unknown as {
  __jobs?: { handlers: Map<string, Handler>; draining: Promise<void>; started: boolean };
};
const jobs = (state.__jobs ??= { handlers: new Map(), draining: Promise.resolve(), started: false });

export function registerHandler(type: string, handler: Handler): void {
  jobs.handlers.set(type, handler);
}

/** Adds a background job; if the runner is active it starts on it right away. */
export async function enqueue(type: string, payload: Record<string, string>): Promise<Job> {
  const job = await db.job.create({ data: { type, payload: JSON.stringify(payload) } });
  if (jobs.started) void runPendingJobs();
  return job;
}

async function runOne(): Promise<boolean> {
  // Only job types this process knows: during a deploy the old and the new version of the site run
  // side by side on the same database, and the old one must leave the new types to the new one.
  const job = await db.job.findFirst({
    where: { status: "QUEUED", type: { in: [...jobs.handlers.keys()] } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  if (!job) return false;
  // Claim it only if no other process did in the meantime.
  const { count } = await db.job.updateMany({ where: { id: job.id, status: "QUEUED" }, data: { status: "RUNNING", startedAt: new Date() } });
  if (count === 0) return true; // taken elsewhere; look for the next one
  let error: string | null = null;
  try {
    const handler = jobs.handlers.get(job.type)!;
    await handler(JSON.parse(job.payload));
  } catch (caught) {
    error = (caught instanceof Error ? caught.message : "Job failed").slice(0, 500);
  }
  await db.job.update({ where: { id: job.id }, data: { status: error ? "FAILED" : "DONE", error, finishedAt: new Date() } });
  return true;
}

/** Runs queued jobs until none are left. Calls are chained, so jobs never overlap. */
export function runPendingJobs(): Promise<void> {
  jobs.draining = jobs.draining.then(async () => {
    try {
      while (await runOne());
    } catch (error) {
      console.error("job runner:", error instanceof Error ? error.message : "unknown error");
    }
  });
  return jobs.draining;
}

/** Jobs that were RUNNING when the server stopped go back to the queue. */
export async function recoverStaleJobs(): Promise<void> {
  await db.job.updateMany({ where: { status: "RUNNING" }, data: { status: "QUEUED", startedAt: null } });
}

/** Called once at server start. */
export async function startJobRunner(): Promise<void> {
  if (jobs.started) return;
  jobs.started = true;
  await recoverStaleJobs();
  void runPendingJobs();
  setInterval(() => void runPendingJobs(), 15_000).unref();
}
