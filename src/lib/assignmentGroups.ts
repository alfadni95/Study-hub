import { deadlineStatus, riyadhDay } from "./dates";

/** "This week" is today and the six days after it, in Riyadh. */
export const WEEK_DAYS = 7;

/** The first Riyadh day after this week, "2026-12-28". */
export function weekEnd(now: Date): string {
  return riyadhDay(new Date(now.getTime() + WEEK_DAYS * 86_400_000));
}

/** Assignments by when they are due: what is ahead soonest first, what is behind most recent first. */
export function groupByDue<T extends { dueAt: Date; isDone: boolean }>(items: T[], now: Date): Record<"overdue" | "week" | "later" | "done", T[]> {
  const groups: Record<"overdue" | "week" | "later" | "done", T[]> = { overdue: [], week: [], later: [], done: [] };
  const end = weekEnd(now);
  for (const item of [...items].sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())) {
    const status = deadlineStatus(item.dueAt, now, item.isDone);
    if (status === "done" || status === "overdue") groups[status].unshift(item);
    else groups[riyadhDay(item.dueAt) < end ? "week" : "later"].push(item);
  }
  return groups;
}
