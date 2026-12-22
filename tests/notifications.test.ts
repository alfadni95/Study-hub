import { describe, expect, test } from "vitest";
import { db } from "@/lib/db";
import { housekeeping } from "@/lib/housekeeping";
import * as content from "@/lib/services/content";
import * as discussion from "@/lib/services/discussion";
import * as notifications from "@/lib/services/notifications";
import { makeCourse, makeUser } from "./helpers/factory";

const HOUR = 3_600_000;
const kindsFor = async (userId: string) => (await db.notification.findMany({ where: { userId } })).map((n) => n.kind).sort();

async function setup() {
  const admin = await makeUser("ADMIN");
  const follower = await makeUser();
  const course = await makeCourse();
  const other = await makeCourse();
  await db.userCourse.create({ data: { userId: follower.id, courseId: course.id } });
  return { admin, follower, course, other };
}

describe("new lecture", () => {
  test("publishing a lecture notifies users who follow its course; published, hidden and published again notifies once", async () => {
    const s = await setup();
    const draft = await content.saveLecture(s.admin, { courseId: s.course.id, number: 1, title: "Sampling", published: false });
    expect(await kindsFor(s.follower.id)).toEqual([]);
    const input = { id: draft.id, courseId: s.course.id, number: 1, title: "Sampling" };
    await content.saveLecture(s.admin, { ...input, published: true });
    await content.saveLecture(s.admin, { ...input, published: false });
    await content.saveLecture(s.admin, { ...input, published: true });
    expect(await kindsFor(s.follower.id)).toEqual(["NEW_LECTURE"]);
    expect((await db.notification.findFirstOrThrow({ where: { userId: s.follower.id } })).lectureId).toBe(draft.id);
  });

  test("users with no course selection get every course; a user who chose another course does not; deactivated users get nothing; the publisher is not notified", async () => {
    const s = await setup();
    const everything = await makeUser();
    const elsewhere = await makeUser();
    await db.userCourse.create({ data: { userId: elsewhere.id, courseId: s.other.id } });
    const gone = await makeUser("STUDENT", { active: false });
    await content.saveLecture(s.admin, { courseId: s.course.id, number: 1, title: "Sampling", published: true });
    expect(await kindsFor(everything.id)).toEqual(["NEW_LECTURE"]);
    expect(await kindsFor(elsewhere.id)).toEqual([]);
    expect(await kindsFor(gone.id)).toEqual([]);
    expect(await kindsFor(s.admin.id)).toEqual([]);
  });
});

describe("the list", () => {
  test("each notification carries its course, so the page can show the course's colour", async () => {
    const s = await setup();
    await content.saveLecture(s.admin, { courseId: s.course.id, number: 1, title: "Sampling", published: true });
    await db.assignment.create({ data: { courseId: s.course.id, title: "HW1", dueAt: new Date(Date.now() + 5 * HOUR), published: true } });
    await notifications.ensureDeadlineNotifications(s.follower);
    const items = await notifications.listNotifications(s.follower);
    expect(items).toHaveLength(2);
    expect(items.map((item) => (item.lecture ?? item.assignment)?.course)).toEqual([1, 2].map(() => ({ id: s.course.id, code: s.course.code })));
  });
});

describe("replies", () => {
  test("a reply notifies the post's author, not someone replying to their own post", async () => {
    const s = await setup();
    const replier = await makeUser();
    const lecture = await content.saveLecture(s.admin, { courseId: s.course.id, number: 1, title: "Sampling", published: true });
    const post = await discussion.createPost(s.follower, { lectureId: lecture.id, text: "Why?" });
    await discussion.createPost(s.follower, { lectureId: lecture.id, parentId: post.id, text: "Answering myself" });
    expect((await kindsFor(s.follower.id)).filter((k) => k === "REPLY")).toEqual([]);
    const reply = await discussion.createPost(replier, { lectureId: lecture.id, parentId: post.id, text: "Because" });
    await discussion.createPost(replier, { lectureId: lecture.id, parentId: post.id, text: "And also" });
    const replies = await db.notification.findMany({ where: { userId: s.follower.id, kind: "REPLY" } });
    expect(replies).toHaveLength(2);
    expect(replies.map((n) => n.postId)).toContain(reply.id);
    expect(replies.every((n) => n.lectureId === lecture.id)).toBe(true);
  });
});

describe("deadlines", () => {
  test("published, not done, in my courses, due within 24 h; created once however many times pages load", async () => {
    const s = await setup();
    const now = new Date("2026-11-20T09:00:00Z");
    const make = (title: string, dueAt: Date, extra: Record<string, unknown> = {}) =>
      db.assignment.create({ data: { courseId: s.course.id, title, dueAt, published: true, ...extra } });
    const soon = await make("soon", new Date(now.getTime() + 23 * HOUR));
    await make("later", new Date(now.getTime() + 25 * HOUR));
    await make("overdue", new Date(now.getTime() - HOUR));
    await make("hidden", new Date(now.getTime() + HOUR), { published: false });
    const done = await make("done", new Date(now.getTime() + 2 * HOUR));
    await db.assignmentDone.create({ data: { userId: s.follower.id, assignmentId: done.id } });
    await db.assignment.create({ data: { courseId: s.other.id, title: "other course", dueAt: new Date(now.getTime() + HOUR), published: true } });
    await notifications.ensureDeadlineNotifications(s.follower, now);
    await notifications.ensureDeadlineNotifications(s.follower, now);
    const rows = await db.notification.findMany({ where: { userId: s.follower.id, kind: "DEADLINE" } });
    expect(rows.map((n) => n.assignmentId)).toEqual([soon.id]);
  });
});

describe("reading and clean-up", () => {
  test("unread count and mark all read", async () => {
    const s = await setup();
    await content.saveLecture(s.admin, { courseId: s.course.id, number: 1, title: "One", published: true });
    await content.saveLecture(s.admin, { courseId: s.course.id, number: 2, title: "Two", published: true });
    expect(await notifications.unreadNotificationCount(s.follower)).toBe(2);
    const list = await notifications.listNotifications(s.follower);
    expect(list).toHaveLength(2);
    expect(list[0].lecture?.title).toBe("Two");
    await notifications.markAllRead(s.follower);
    expect(await notifications.unreadNotificationCount(s.follower)).toBe(0);
  });

  test("notifications older than 60 days are deleted by housekeeping", async () => {
    const s = await setup();
    const now = new Date();
    await db.notification.createMany({
      data: [
        { userId: s.follower.id, kind: "NEW_LECTURE", key: `old-${s.follower.id}`, createdAt: new Date(now.getTime() - 61 * 24 * HOUR) },
        { userId: s.follower.id, kind: "NEW_LECTURE", key: `new-${s.follower.id}`, createdAt: new Date(now.getTime() - 59 * 24 * HOUR) },
      ],
    });
    await housekeeping(now);
    expect((await db.notification.findMany({ where: { userId: s.follower.id } })).map((n) => n.key)).toEqual([`new-${s.follower.id}`]);
  });
});
