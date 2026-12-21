// All dates are shown in Riyadh time (UTC+3, no daylight saving), Gregorian, Latin digits.
import { ValidationError } from "./errors";

export const TIME_ZONE = "Asia/Riyadh";
const RIYADH_OFFSET = "+03:00";

const tag = (locale: string) => (locale === "ar" ? "ar-u-nu-latn-ca-gregory" : "en-GB");

export type DeadlineStatus = "done" | "overdue" | "soon" | "upcoming";

/** "soon" means due within the next 48 hours. */
export function deadlineStatus(dueAt: Date, now: Date, done: boolean): DeadlineStatus {
  if (done) return "done";
  const left = dueAt.getTime() - now.getTime();
  if (left < 0) return "overdue";
  return left <= 48 * 3_600_000 ? "soon" : "upcoming";
}

/** Reads a `datetime-local` value ("2026-11-20T23:59") as Riyadh wall-clock time. */
export function parseRiyadhLocal(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new ValidationError("Invalid date and time");
  const date = new Date(`${value}:00${RIYADH_OFFSET}`);
  if (Number.isNaN(date.getTime())) throw new ValidationError("Invalid date and time");
  return date;
}

/** A due time from the admin API: Riyadh wall-clock ("2026-11-26T23:59") or a full time with its own offset. */
export function parseDueTime(value: string): Date {
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return parseRiyadhLocal(value);
  const date = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value) ? new Date(value) : new Date(Number.NaN);
  if (Number.isNaN(date.getTime())) throw new ValidationError('dueAt must look like "2026-11-26T23:59" (Riyadh time)');
  return date;
}

/** Reads a `date` value ("2026-11-20") as noon in Riyadh, so the day never shifts. */
export function parseRiyadhDate(value: string): Date {
  return parseRiyadhLocal(`${value}T12:00`);
}

/** The reverse of parseRiyadhLocal, for filling a `datetime-local` input. */
export function toRiyadhLocalInput(date: Date): string {
  return new Date(date.getTime() + 3 * 3_600_000).toISOString().slice(0, 16);
}

export function formatDateTime(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(tag(locale), {
    timeZone: TIME_ZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

export function formatDate(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(tag(locale), { timeZone: TIME_ZONE, day: "numeric", month: "short", year: "numeric" }).format(date);
}

/** The calendar day in Riyadh, "2026-11-20". */
export function riyadhDay(date: Date): string {
  return toRiyadhLocalInput(date).slice(0, 10);
}

/** Today and the days after it in Riyadh, for a week strip. */
export function nextDays(now: Date, count: number, locale: string): { key: string; weekday: string; day: string }[] {
  const weekday = new Intl.DateTimeFormat(tag(locale), { timeZone: TIME_ZONE, weekday: "short" });
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(now.getTime() + i * 86_400_000); // Riyadh has no daylight saving: a day is always 24 h
    const key = riyadhDay(date);
    return { key, weekday: weekday.format(date), day: String(Number(key.slice(8))) };
  });
}

/** "in 2 days", "in 5 hours", "3 hours ago" — in the given language. */
export function countdown(dueAt: Date, now: Date, locale: string): string {
  const ms = dueAt.getTime() - now.getTime();
  const abs = Math.abs(ms);
  const sign = ms < 0 ? -1 : 1;
  const format = new Intl.RelativeTimeFormat(locale === "ar" ? "ar-u-nu-latn" : "en", { numeric: "always" });
  if (abs < 3_600_000) return format.format(sign * Math.floor(abs / 60_000), "minute");
  if (abs < 48 * 3_600_000) return format.format(sign * Math.floor(abs / 3_600_000), "hour");
  return format.format(sign * Math.floor(abs / 86_400_000), "day");
}
