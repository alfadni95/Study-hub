import { expect, test } from "vitest";
import { db } from "@/lib/db";
import * as content from "@/lib/services/content";
import { courseCards, courseChannels } from "@/lib/services/courseCards";
import { CHANNELS } from "@/lib/signal";
import { makeCourse, makeUser } from "./helpers/factory";

test("a course keeps its channel when another is added, moved or renamed", async () => {
  const first = await makeCourse();
  const second = await makeCourse();
  const before = await courseChannels();
  expect(before[first.id]).not.toBe(before[second.id]);
  await makeCourse();
  await db.course.update({ where: { id: second.id }, data: { position: -5, code: "AAA" } });
  const after = await courseChannels();
  expect(after[first.id]).toBe(before[first.id]);
  expect(after[second.id]).toBe(before[second.id]);
});

test("the seventh course starts the channels again", async () => {
  for (let i = 0; i <= CHANNELS; i++) await makeCourse();
  const values = Object.values(await courseChannels());
  expect(values.length).toBeGreaterThan(CHANNELS);
  expect(Math.max(...values)).toBe(CHANNELS - 1);
});

test("each card holds the published lectures in order, with this student's done marks", async () => {
  const admin = await makeUser("ADMIN");
  const [sara, omar] = [await makeUser(), await makeUser()];
  const course = await makeCourse();
  const mk = (number: number, published = true) => content.saveLecture(admin, { courseId: course.id, number, title: `L${number}`, published });
  await mk(2);
  const one = await mk(1);
  await mk(3, false);
  await content.toggleLectureDone(sara, one.id);
  await content.toggleMyCourse(sara, course.id);
  const card = async (user: typeof sara) => (await courseCards(user)).find((c) => c.id === course.id)!;
  expect((await card(sara)).lectures.map((l) => [l.number, l.done])).toEqual([[1, true], [2, false]]);
  expect((await card(omar)).lectures.map((l) => l.done)).toEqual([false, false]);
  expect((await card(sara)).mine).toBe(true);
  expect((await card(omar)).mine).toBe(false);
  expect((await card(admin)).lectures).toHaveLength(2); // drafts are nobody's progress
});
