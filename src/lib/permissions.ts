export type Role = "ADMIN" | "INSTRUCTOR" | "STUDENT";
export const ROLES: Role[] = ["ADMIN", "INSTRUCTOR", "STUDENT"];

type Who = { id: string; role: string };

export const isAdmin = (user: Who) => user.role === "ADMIN";
export const isStaff = (user: Who) => user.role === "ADMIN" || user.role === "INSTRUCTOR";

/** SPEC §4: admins manage all courses, instructors only the ones they teach, students none. */
export function canManageCourse(user: Who, course: { instructorIds: string[] }): boolean {
  if (user.role === "ADMIN") return true;
  if (user.role === "INSTRUCTOR") return course.instructorIds.includes(user.id);
  return false;
}
