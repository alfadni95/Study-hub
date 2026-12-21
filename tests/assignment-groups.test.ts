import { expect, test } from "vitest";
import { groupByDue } from "@/lib/assignmentGroups";

// Monday 21 December 2026, 10:00 in Riyadh.
const now = new Date("2026-12-21T07:00:00Z");
const item = (title: string, dueAt: string, isDone = false) => ({ title, dueAt: new Date(dueAt), isDone });
const titles = (items: { title: string }[]) => items.map((i) => i.title);

test("overdue, the next seven days, later and done", () => {
  const groups = groupByDue(
    [
      item("older", "2026-12-10T10:00:00Z"),
      item("yesterday", "2026-12-20T08:59:00Z"),
      item("an hour ago", "2026-12-21T06:00:00Z"),
      item("tonight", "2026-12-21T20:59:00Z"),
      item("last minute of the 27th", "2026-12-27T20:59:00Z"),
      item("first minute of the 28th", "2026-12-27T21:00:00Z"),
      item("done early", "2026-12-30T10:00:00Z", true),
      item("done long ago", "2026-12-01T10:00:00Z", true),
    ],
    now,
  );
  expect(titles(groups.overdue)).toEqual(["an hour ago", "yesterday", "older"]);
  expect(titles(groups.week)).toEqual(["tonight", "last minute of the 27th"]);
  expect(titles(groups.later)).toEqual(["first minute of the 28th"]);
  expect(titles(groups.done)).toEqual(["done early", "done long ago"]);
});
