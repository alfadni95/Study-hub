import { describe, expect, test } from "vitest";
import { canManageCourse, isAdmin, isStaff } from "@/lib/permissions";

const admin = { id: "a", role: "ADMIN" };
const instructor = { id: "i", role: "INSTRUCTOR" };
const student = { id: "s", role: "STUDENT" };

describe("canManageCourse (SPEC §4)", () => {
  test("admin manages every course", () => {
    expect(canManageCourse(admin, { instructorIds: [] })).toBe(true);
  });
  test("instructor manages a course they teach", () => {
    expect(canManageCourse(instructor, { instructorIds: ["i"] })).toBe(true);
  });
  test("instructor cannot manage another instructor's course", () => {
    expect(canManageCourse(instructor, { instructorIds: ["other"] })).toBe(false);
  });
  test("student never manages, even if listed by mistake", () => {
    expect(canManageCourse(student, { instructorIds: ["s"] })).toBe(false);
  });
});

test("isAdmin and isStaff", () => {
  expect(isAdmin(admin)).toBe(true);
  expect(isAdmin(instructor)).toBe(false);
  expect(isStaff(instructor)).toBe(true);
  expect(isStaff(student)).toBe(false);
});
