import type { User } from "@/generated/prisma/client";
import { db } from "../db";
import { isAdmin } from "../permissions";
import { myCourseIds } from "./myCourses";
import { type NotificationRow, schedulePush } from "./push";

// In-site notifications (SPEC §7.8): a new lecture in my courses, a reply to my post, and a
// deadline within 24 hours. Each has a unique key so it is created once; new ones are also pushed
// to the owner's phones (see push.ts). No email.

type Actor = Pick<User, "id" | "role">;
const DAY = 86_400_000;
const KEEP_DAYS = 60;

async function createOnce(rows: NotificationRow[]): Promise<number> {
  if (rows.length === 0) return 0;
  const existing = new Set((await db.notification.findMany({ where: { key: { in: rows.map((r) => r.key) } }, select: { key: true } })).map((r) => r.key));
  const created: NotificationRow[] = [];
  for (const row of rows.filter((r) => !existing.has(r.key))) {
    // Two page loads at the same moment may race; the unique key keeps one (and only it is pushed).
    if (await db.notification.create({ data: row }).then(() => true, () => false)) created.push(row);
  }
  schedulePush(created); // also to the owners' phones, in the background
  return created.length;
}

/** A lecture became visible: tell every active user who follows its course (no selection = all courses). */
export async function notifyNewLecture(lectureId: string, publisherId: string): Promise<void> {
  const lecture = await db.lecture.findUnique({ where: { id: lectureId }, select: { courseId: true, published: true } });
  if (!lecture?.published) return;
  const users = await db.user.findMany({
    where: {
      active: true,
      id: { not: publisherId },
      OR: [{ myCourses: { none: {} } }, { myCourses: { some: { courseId: lecture.courseId } } }],
    },
    select: { id: true },
  });
  await createOnce(users.map((u) => ({ userId: u.id, kind: "NEW_LECTURE", key: `NEW_LECTURE:${u.id}:${lectureId}`, lectureId })));
}

/** Someone replied under a post: tell the post's author (not when they reply to themselves). */
export async function notifyReply(replyId: string): Promise<void> {
  const reply = await db.post.findUnique({ where: { id: replyId }, select: { userId: true, lectureId: true, parent: { select: { userId: true, user: { select: { active: true } } } } } });
  if (!reply?.parent || reply.parent.userId === reply.userId || !reply.parent.user.active) return;
  const author = reply.parent.userId;
  await createOnce([{ userId: author, kind: "REPLY", key: `REPLY:${author}:${replyId}`, lectureId: reply.lectureId, postId: replyId }]);
}

/** Called on page loads: published, not done, in my courses, due within the next 24 hours. */
export async function ensureDeadlineNotifications(user: Actor, now = new Date()): Promise<number> {
  const courseIds = await myCourseIds(user);
  const due = await db.assignment.findMany({
    where: {
      published: true,
      dueAt: { gt: now, lte: new Date(now.getTime() + DAY) },
      done: { none: { userId: user.id } },
      ...(courseIds ? { courseId: { in: courseIds } } : {}),
    },
    select: { id: true },
  });
  if (due.length === 0) return 0;
  return createOnce(due.map((a) => ({ userId: user.id, kind: "DEADLINE", key: `DEADLINE:${user.id}:${a.id}`, assignmentId: a.id })));
}

/**
 * Hourly (from housekeeping): deadline reminders for every active user, so a student who does not
 * open the site still gets the phone notification a day before. Returns how many were created.
 */
export async function sweepDeadlines(now = new Date()): Promise<number> {
  const soon = await db.assignment.count({ where: { published: true, dueAt: { gt: now, lte: new Date(now.getTime() + DAY) } } });
  if (soon === 0) return 0;
  const users = await db.user.findMany({ where: { active: true }, select: { id: true, role: true } });
  let created = 0;
  for (const user of users) created += await ensureDeadlineNotifications(user, now);
  return created;
}

/**
 * Only notifications about things the user can still open: a lecture or assignment that was
 * hidden afterwards disappears from the list (and its title with it), except for its staff.
 */
function stillVisible(user: Actor) {
  if (isAdmin(user)) return {};
  const teaches = user.role === "INSTRUCTOR" ? { course: { instructors: { some: { userId: user.id } } } } : null;
  return {
    AND: [
      { OR: [{ lectureId: null }, { lecture: { published: true } }, ...(teaches ? [{ lecture: teaches }] : [])] },
      { OR: [{ assignmentId: null }, { assignment: { published: true } }, ...(teaches ? [{ assignment: teaches }] : [])] },
    ],
  };
}

export async function listNotifications(user: Actor) {
  return db.notification.findMany({
    where: { userId: user.id, ...stillVisible(user) },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      lecture: { select: { id: true, title: true, number: true, course: { select: { id: true, code: true } } } },
      post: { select: { id: true, text: true, user: { select: { name: true } } } },
      assignment: { select: { id: true, title: true, dueAt: true, course: { select: { id: true, code: true } } } },
    },
  });
}

export async function unreadNotificationCount(user: Actor): Promise<number> {
  return db.notification.count({ where: { userId: user.id, readAt: null, ...stillVisible(user) } });
}

export async function markAllRead(user: Actor, now = new Date()): Promise<void> {
  await db.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: now } });
}

export async function deleteOldNotifications(now = new Date()): Promise<void> {
  await db.notification.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - KEEP_DAYS * DAY) } } });
}
