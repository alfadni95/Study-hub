import type { User } from "@/generated/prisma/client";
import { db } from "../db";

// Kept apart from home.ts on purpose: content.ts → notifications.ts needs this, and home.ts imports
// assignments.ts, which imports content.ts (a cycle that left a zod schema undefined at load).

/** The courses a user chose under "My courses", or null when they chose none (= every course). */
export async function myCourseIds(user: Pick<User, "id">): Promise<string[] | null> {
  const chosen = await db.userCourse.findMany({ where: { userId: user.id }, select: { courseId: true } });
  return chosen.length > 0 ? chosen.map((c) => c.courseId) : null;
}
