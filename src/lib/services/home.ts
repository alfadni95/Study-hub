import type { User } from "@/generated/prisma/client";
import { db } from "../db";
import { listAssignments } from "./assignments";

type Actor = Pick<User, "id" | "role">;
const DAY = 86_400_000;

/** Everything the Home page shows for one student. */
export async function homeData(user: Actor, now: Date) {
  const chosen = await db.userCourse.findMany({ where: { userId: user.id }, select: { courseId: true } });
  const chosenIds = chosen.map((c) => c.courseId);
  // "My courses" narrows Home; a student who has not chosen any sees every course.
  const courses = await db.course.findMany({
    where: chosenIds.length > 0 ? { id: { in: chosenIds } } : {},
    orderBy: [{ position: "asc" }, { code: "asc" }],
    select: { id: true, code: true, title: true },
  });
  const courseIds = courses.map((c) => c.id);

  // Not done; overdue items stay for two weeks so they are not silently forgotten.
  const deadlines = (await listAssignments(user, { courseIds }))
    .filter((a) => a.published && !a.isDone && a.dueAt.getTime() > now.getTime() - 14 * DAY)
    .slice(0, 8);

  const newLectures = await db.lecture.findMany({
    where: { courseId: { in: courseIds }, published: true, publishedAt: { gte: new Date(now.getTime() - 7 * DAY), lte: now } },
    orderBy: { publishedAt: "desc" },
    take: 8,
    select: { id: true, courseId: true, number: true, title: true, packStatus: true, course: { select: { code: true } } },
  });

  // "Continue": whichever the student touched last — a recording or a document.
  const lectureSelect = { select: { id: true, number: true, title: true, course: { select: { code: true } } } };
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
  const resume = latest
    ? {
        lectureId: latest.resource.lecture.id,
        lectureTitle: latest.resource.lecture.title,
        lectureNumber: latest.resource.lecture.number,
        courseCode: latest.resource.lecture.course.code,
        kind: latest.resource.kind,
        page: "page" in latest ? latest.page : null,
        position: "position" in latest ? latest.position : null,
        duration: "duration" in latest ? latest.duration : null,
      }
    : null;

  return { courses, hasChosenCourses: chosenIds.length > 0, deadlines, newLectures, resume };
}
