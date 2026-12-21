import { cache } from "react";
import type { User } from "@/generated/prisma/client";
import { db } from "../db";
import { CHANNELS } from "../signal";

export type CourseCard = {
  id: string;
  code: string;
  title: string;
  /** Which colour and signal the course has (0…5). */
  channel: number;
  /** Chosen under "My courses". */
  mine: boolean;
  /** Published lectures only, in order. */
  lectures: { id: string; number: number; title: string; done: boolean }[];
};

/**
 * Every course's channel, given in the order the courses were created, so adding, moving or renaming
 * a course never changes another one's colour. Read once per request.
 */
export const courseChannels = cache(async (): Promise<Record<string, number>> => {
  const courses = await db.course.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } });
  return Object.fromEntries(courses.map((course, i) => [course.id, i % CHANNELS]));
});

const cardsOf = cache(async (userId: string): Promise<CourseCard[]> => {
  const [channels, courses] = await Promise.all([
    courseChannels(),
    db.course.findMany({
      orderBy: [{ position: "asc" }, { code: "asc" }],
      select: {
        id: true,
        code: true,
        title: true,
        members: { where: { userId }, select: { userId: true } },
        lectures: {
          where: { published: true },
          orderBy: [{ number: "asc" }, { createdAt: "asc" }],
          select: { id: true, number: true, title: true, done: { where: { userId }, select: { userId: true } } },
        },
      },
    }),
  ]);
  return courses.map(({ members, lectures, ...course }) => ({
    ...course,
    channel: channels[course.id] ?? 0,
    mine: members.length > 0,
    lectures: lectures.map(({ done, ...lecture }) => ({ ...lecture, done: done.length > 0 })),
  }));
});

/** All courses with one student's progress, for the side rail, Home and Courses. Read once per request. */
export function courseCards(user: Pick<User, "id">): Promise<CourseCard[]> {
  return cardsOf(user.id);
}

/** The courses to show a student: the chosen ones, or all when none are chosen. */
export function shownCourses(cards: CourseCard[]): CourseCard[] {
  return cards.some((card) => card.mine) ? cards.filter((card) => card.mine) : cards;
}
