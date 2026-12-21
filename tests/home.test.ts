import { describe, expect, test } from "vitest";
import { db } from "@/lib/db";
import * as assignments from "@/lib/services/assignments";
import * as content from "@/lib/services/content";
import { homeData } from "@/lib/services/home";
import { saveDocumentPage } from "@/lib/services/study";
import { makeCourse, makeUser } from "./helpers/factory";

const now = new Date("2026-11-18T09:00:00Z");
const days = (n: number) => new Date(now.getTime() + n * 86_400_000);

async function world() {
  const admin = await makeUser("ADMIN");
  const student = await makeUser();
  const dsp = await makeCourse();
  const control = await makeCourse();
  return { admin, student, dsp, control };
}

describe("home: upcoming deadlines", () => {
  test("not-done assignments, soonest first; done ones are left out", async () => {
    const { admin, student, dsp } = await world();
    await assignments.saveAssignment(admin, { courseId: dsp.id, title: "B", dueAt: days(5), published: true });
    await assignments.saveAssignment(admin, { courseId: dsp.id, title: "A", dueAt: days(2), published: true });
    const finished = await assignments.saveAssignment(admin, { courseId: dsp.id, title: "Finished", dueAt: days(1), published: true });
    await assignments.toggleAssignmentDone(student, finished.id);
    await assignments.saveAssignment(admin, { courseId: dsp.id, title: "Draft", dueAt: days(1), published: false });
    const home = await homeData(student, now);
    const mine = home.deadlines.filter((a) => a.courseId === dsp.id).map((a) => a.title);
    expect(mine).toEqual(["A", "B"]);
  });

  test("recently overdue work stays visible, very old overdue work does not", async () => {
    const { admin, student, dsp } = await world();
    await assignments.saveAssignment(admin, { courseId: dsp.id, title: "Late", dueAt: days(-2), published: true });
    await assignments.saveAssignment(admin, { courseId: dsp.id, title: "Ancient", dueAt: days(-40), published: true });
    const titles = (await homeData(student, now)).deadlines.filter((a) => a.courseId === dsp.id).map((a) => a.title);
    expect(titles).toEqual(["Late"]);
  });

  test("with 'my courses' chosen, only those courses count; with none chosen, all do", async () => {
    const { admin, student, dsp, control } = await world();
    await assignments.saveAssignment(admin, { courseId: dsp.id, title: "DSP HW", dueAt: days(2), published: true });
    await assignments.saveAssignment(admin, { courseId: control.id, title: "Control Lab", dueAt: days(3), published: true });
    const titlesOf = async () =>
      (await homeData(student, now)).deadlines.filter((a) => [dsp.id, control.id].includes(a.courseId)).map((a) => a.title);
    expect(await titlesOf()).toEqual(["DSP HW", "Control Lab"]);
    await content.toggleMyCourse(student, dsp.id);
    expect(await titlesOf()).toEqual(["DSP HW"]);
    expect((await homeData(student, now)).courses.map((c) => c.id)).toEqual([dsp.id]);
  });
});

describe("home: what is due next is never crowded out", () => {
  test("nine overdue assignments leave room: the two latest show, the rest are counted", async () => {
    const { admin, student, dsp } = await world();
    await content.toggleMyCourse(student, dsp.id);
    for (let i = 1; i <= 9; i++) await assignments.saveAssignment(admin, { courseId: dsp.id, title: `Late ${i}`, dueAt: days(-i), published: true });
    await assignments.saveAssignment(admin, { courseId: dsp.id, title: "Next", dueAt: days(3), published: true });
    const home = await homeData(student, now);
    expect(home.deadlines.map((a) => a.title)).toEqual(["Late 2", "Late 1", "Next"]);
    expect(home.moreOverdue).toBe(7);
  });

  test("the week holds every pending deadline of the next seven days", async () => {
    const { admin, student, dsp } = await world();
    await content.toggleMyCourse(student, dsp.id);
    for (let i = 0; i < 9; i++) await assignments.saveAssignment(admin, { courseId: dsp.id, title: `W${i}`, dueAt: days(1), published: true });
    await assignments.saveAssignment(admin, { courseId: dsp.id, title: "Late", dueAt: days(-1), published: true });
    await assignments.saveAssignment(admin, { courseId: dsp.id, title: "Eighth day", dueAt: days(7), published: true });
    await assignments.saveAssignment(admin, { courseId: dsp.id, title: "Draft", dueAt: days(1), published: false });
    const { week } = await homeData(student, now);
    expect(week.map((a) => a.title).sort()).toEqual(Array.from({ length: 9 }, (_, i) => `W${i}`));
  });
});

describe("home: new this week", () => {
  test("lectures published in the last 7 days, newest first; drafts and older ones are left out", async () => {
    const { admin, student, dsp } = await world();
    const mk = async (title: string, publishedAt: Date | null) => {
      const lecture = await content.saveLecture(admin, { courseId: dsp.id, number: 1, title, published: publishedAt !== null });
      await db.lecture.update({ where: { id: lecture.id }, data: { publishedAt } });
    };
    await mk("Two days ago", days(-2));
    await mk("Yesterday", days(-1));
    await mk("Old", days(-9));
    await mk("Draft", null);
    const titles = (await homeData(student, now)).newLectures.filter((l) => l.courseId === dsp.id).map((l) => l.title);
    expect(titles).toEqual(["Yesterday", "Two days ago"]);
  });
});

describe("home: continue", () => {
  test("null when the student has not opened anything", async () => {
    const { student } = await world();
    expect((await homeData(student, now)).resume).toBeNull();
  });

  test("the most recently viewed document and its page; hidden lectures are skipped", async () => {
    const { admin, student, dsp } = await world();
    const mk = async (title: string) => {
      const lecture = await content.saveLecture(admin, { courseId: dsp.id, number: 1, title, published: true });
      const resource = await db.resource.create({ data: { lectureId: lecture.id, kind: "DOCUMENT", label: `${title} slides` } });
      return { lecture, resource };
    };
    const first = await mk("First");
    const second = await mk("Second");
    await saveDocumentPage(student, first.resource.id, 4);
    await new Promise((r) => setTimeout(r, 20));
    await saveDocumentPage(student, second.resource.id, 7);
    let resume = (await homeData(student, now)).resume;
    expect(resume).toMatchObject({ lectureId: second.lecture.id, lectureTitle: "Second", courseId: dsp.id, page: 7 });
    await db.lecture.update({ where: { id: second.lecture.id }, data: { published: false } });
    resume = (await homeData(student, now)).resume;
    expect(resume).toMatchObject({ lectureId: first.lecture.id, page: 4 });
  });
});
