import { db } from "@/lib/db";

let n = 0;
/** Test users use a fixed fake hash; tests that check passwords hash their own. */
export function makeUser(role: "ADMIN" | "INSTRUCTOR" | "STUDENT" = "STUDENT", extra: Record<string, unknown> = {}) {
  n += 1;
  return db.user.create({
    data: { email: `u${n}-${Date.now()}@example.com`, name: `User ${n}`, passwordHash: "x", role, ...extra },
  });
}

export function makeCourse(instructorIds: string[] = []) {
  n += 1;
  return db.course.create({
    data: {
      code: `C${n}`,
      title: `Course ${n}`,
      instructors: { create: instructorIds.map((userId) => ({ userId })) },
    },
  });
}
