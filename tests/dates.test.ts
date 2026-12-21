import { afterAll, describe, expect, test } from "vitest";
import { countdown, deadlineStatus, formatDate, formatDateTime, nextDays, parseRiyadhLocal, riyadhDay, toRiyadhLocalInput } from "@/lib/dates";

const originalTz = process.env.TZ;
afterAll(() => {
  process.env.TZ = originalTz;
});

// The same results are required whatever timezone the server (or test machine) is in.
describe.each(["Asia/Riyadh", "America/New_York", "UTC", "Asia/Tokyo"])("with TZ=%s", (tz) => {
  test("form input is read as Riyadh wall-clock time", () => {
    process.env.TZ = tz;
    expect(parseRiyadhLocal("2026-11-20T23:59").toISOString()).toBe("2026-11-20T20:59:00.000Z");
  });

  test("a date is shown back in the form as Riyadh time", () => {
    process.env.TZ = tz;
    expect(toRiyadhLocalInput(new Date("2026-11-20T20:59:00Z"))).toBe("2026-11-20T23:59");
  });

  test("a 23:59 Riyadh deadline is 'soon' one minute before and 'overdue' one second after", () => {
    process.env.TZ = tz;
    const due = parseRiyadhLocal("2026-11-20T23:59");
    expect(deadlineStatus(due, new Date("2026-11-20T20:58:00Z"), false)).toBe("soon");
    expect(deadlineStatus(due, new Date("2026-11-20T20:59:01Z"), false)).toBe("overdue");
  });

  test("the displayed time is the Riyadh time", () => {
    process.env.TZ = tz;
    expect(formatDateTime(new Date("2026-11-20T20:59:00Z"), "en")).toContain("23:59");
    expect(formatDateTime(new Date("2026-11-20T21:30:00Z"), "en")).toMatch(/21 Nov.*00:30/);
  });
});

describe("deadlineStatus", () => {
  const due = new Date("2026-11-20T20:59:00Z");
  const hoursBefore = (h: number) => new Date(due.getTime() - h * 3_600_000);
  test("49 hours before is upcoming", () => expect(deadlineStatus(due, hoursBefore(49), false)).toBe("upcoming"));
  test("exactly 48 hours before is soon", () => expect(deadlineStatus(due, hoursBefore(48), false)).toBe("soon"));
  test("at the exact due moment it is still soon", () => expect(deadlineStatus(due, due, false)).toBe("soon"));
  test("done wins over overdue", () => expect(deadlineStatus(due, hoursBefore(-5), true)).toBe("done"));
  test("done wins over upcoming", () => expect(deadlineStatus(due, hoursBefore(100), true)).toBe("done"));
});

describe("formatting", () => {
  const date = new Date("2026-11-20T20:59:00Z");
  test("Arabic dates use Latin digits and the Gregorian calendar", () => {
    const text = formatDateTime(date, "ar");
    expect(text).not.toMatch(/[٠-٩۰-۹]/);
    expect(text).toContain("20");
    expect(text).toContain("نوفمبر");
    expect(text).toContain("23:59");
  });
  test("formatDate shows the Riyadh calendar day", () => {
    expect(formatDate(new Date("2026-11-20T21:30:00Z"), "en")).toMatch(/21 Nov/);
    expect(formatDate(date, "ar")).not.toMatch(/[٠-٩]/);
  });
});

describe("countdown", () => {
  const now = new Date("2026-11-18T12:00:00Z");
  const after = (ms: number) => new Date(now.getTime() + ms);
  const H = 3_600_000;
  test("two days ahead", () => {
    expect(countdown(after(48 * H + 5000), now, "en")).toBe("in 2 days");
    expect(countdown(after(48 * H + 5000), now, "ar")).toBe("خلال يومين");
  });
  test("hours are used below two days", () => expect(countdown(after(5 * H + 1000), now, "en")).toBe("in 5 hours"));
  test("minutes are used below one hour", () => expect(countdown(after(20 * 60_000 + 1000), now, "en")).toBe("in 20 minutes"));
  test("past deadlines read as ago", () => expect(countdown(after(-3 * H - 1000), now, "en")).toBe("3 hours ago"));
  test("Arabic countdown uses Latin digits", () => {
    expect(countdown(after(5 * 24 * H + 1000), now, "ar")).toMatch(/5/);
    expect(countdown(after(5 * 24 * H + 1000), now, "ar")).not.toMatch(/[٠-٩]/);
  });
});

describe("days in Riyadh", () => {
  test("a late evening and just after midnight are different days", () => {
    expect(riyadhDay(new Date("2026-12-21T20:59:00Z"))).toBe("2026-12-21");
    expect(riyadhDay(new Date("2026-12-21T21:30:00Z"))).toBe("2026-12-22");
  });
  test("the next seven days start today and cross the month", () => {
    const days = nextDays(new Date("2026-12-28T22:00:00Z"), 7, "ar");
    expect(days.map((d) => d.key)).toEqual(["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04"]);
    expect(days.map((d) => d.day)).toEqual(["29", "30", "31", "1", "2", "3", "4"]);
    expect(days[0].weekday).toMatch(/ثلاثاء/);
    expect(nextDays(new Date("2026-12-28T22:00:00Z"), 1, "en")[0].weekday).toBe("Tue");
  });
});
