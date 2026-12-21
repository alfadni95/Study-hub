import type { User } from "@/generated/prisma/client";
import { groupByDue } from "../assignmentGroups";
import { db } from "../db";
import { listAssignments } from "./assignments";
import { myCourseIds } from "./myCourses";

type Actor = Pick<User, "id" | "role">;
const DAY = 86_400_000;
const OVERDUE_SHOWN = 2;
const UPCOMING_SHOWN = 5;

/** Everything the Home page shows for one student. */
export async function homeData(user: Actor, now: Date) {
  const chosenIds = await myCourseIds(user);
  // "My courses" narrows Home; a student who has not chosen any sees every course.
  const courses = await db.course.findMany({
    where: chosenIds ? { id: { in: chosenIds } } : {},
    orderBy: [{ position: "asc" }, { code: "asc" }],
    select: { id: true, code: true, title: true },
  });
  const courseIds = courses.map((c) => c.id);

  // Not done. Overdue items stay for two weeks so they are not silently forgotten, but only the latest
  // ones show, so they never push out what is due next.
  const pending = (await listAssignments(user, { courseIds })).filter((a) => a.published && !a.isDone && a.dueAt.getTime() > now.getTime() - 14 * DAY);
  const { overdue, week, later } = groupByDue(pending, now);
  const deadlines = [...overdue.slice(0, OVERDUE_SHOWN).reverse(), ...[...week, ...later].slice(0, UPCOMING_SHOWN)];
  const moreOverdue = Math.max(0, overdue.length - OVERDUE_SHOWN);

  const newLectures = await db.lecture.findMany({
    where: { courseId: { in: courseIds }, published: true, publishedAt: { gte: new Date(now.getTime() - 7 * DAY), lte: now } },
    orderBy: { publishedAt: "desc" },
    take: 8,
    select: { id: true, courseId: true, number: true, title: true, packStatus: true, course: { select: { code: true } } },
  });

  // "Continue": whichever the student touched last — a recording or a document.
  const lectureSelect = { select: { id: true, courseId: true, number: true, title: true, course: { select: { code: true } } } };
  const [page, media] = await Promise.all([
    db.documentPosition.findFirst({
      where: { userId: user.id, resource: { lecture: { published: true } } },
      orderBy: { updatedAt: "desc" },
      include: { resource: { select: { kind: true, lecture: lectureSelect } } },
    }),
    db.mediaProgress.findFirst({
      where: { userId: user.id, resource: { lecture: { published: true } } },
      orderBy: { updatedAt: "desc" },
      include: { resource: { select: { kind: true, lecture: lectureSelect } } },
    }),
  ]);
  const latest = media && (!page || media.updatedAt >= page.updatedAt) ? media : page;
  const lecture = latest?.resource.lecture; // always set: the queries only match lecture resources
  const resume = latest && lecture
    ? {
        lectureId: lecture.id,
        lectureTitle: lecture.title,
        lectureNumber: lecture.number,
        courseId: lecture.courseId,
        courseCode: lecture.course.code,
        kind: latest.resource.kind,
        page: "page" in latest ? latest.page : null,
        position: "position" in latest ? latest.position : null,
        duration: "duration" in latest ? latest.duration : null,
      }
    : null;

  return { courses, hasChosenCourses: chosenIds !== null, deadlines, moreOverdue, week, newLectures, resume };
}
