// Fixes from the Phase 3 final review.
import { describe, expect, test } from "vitest";
import { errorResponse } from "@/lib/api";
import { createSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseDueTime } from "@/lib/dates";
import { ValidationError } from "@/lib/errors";
import { identify } from "@/lib/requestUser";
import * as content from "@/lib/services/content";
import * as packs from "@/lib/services/packs";
import { createApiToken } from "@/lib/services/tokens";
import { makeCourse, makeUser } from "./helpers/factory";
import { goodPack } from "./pack.test";

describe("a browser behind HTTP basic auth", () => {
  test("an Authorization: Basic header does not hide the session cookie", async () => {
    const user = await makeUser("ADMIN");
    const request = new Request("http://localhost:3000/api/video-upload", {
      headers: { authorization: "Basic dXNlcjpwYXNz", cookie: `sh_session=${await createSession(user.id)}`, origin: "http://localhost:3000" },
    });
    const who = await identify(request, { mutating: true });
    expect(who).not.toBeInstanceOf(Response);
    expect((who as { id: string }).id).toBe(user.id);
  });

  test("a Bearer token is still checked, and a wrong one is refused", async () => {
    const user = await makeUser("ADMIN");
    const { token } = await createApiToken(user, "laptop");
    const ok = await identify(new Request("http://localhost:3000/x", { headers: { authorization: `Bearer ${token}` } }), { mutating: true });
    expect((ok as { id: string }).id).toBe(user.id);
    const bad = await identify(new Request("http://localhost:3000/x", { headers: { authorization: "Bearer shk_wrong" } }), { mutating: true });
    expect((bad as Response).status).toBe(401);
  });
});

describe("due times from the admin API", () => {
  test("Riyadh wall-clock and times with an offset are read; anything else is a ValidationError", () => {
    expect(parseDueTime("2026-11-26T23:59").toISOString()).toBe("2026-11-26T20:59:00.000Z");
    expect(parseDueTime("2026-11-26T20:59:00Z").toISOString()).toBe("2026-11-26T20:59:00.000Z");
    expect(parseDueTime("2026-11-26T23:59:00+03:00").toISOString()).toBe("2026-11-26T20:59:00.000Z");
    for (const bad of ["next Thursday", "2026-11-26", "2026-13-40T99:99", ""]) expect(() => parseDueTime(bad)).toThrow(ValidationError);
  });

  test("a ValidationError becomes a 400 with its message", async () => {
    const response = errorResponse(new ValidationError("dueAt is wrong"));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "dueAt is wrong" });
  });
});

describe("counting reports", () => {
  test("the count is exact (not capped at the 200 listed) and newest reports come first outside the open list", async () => {
    const admin = await makeUser("ADMIN");
    const student = await makeUser();
    const course = await makeCourse();
    const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "Sampling", published: true });
    await packs.putPack(admin, lecture.id, goodPack());
    const before = await packs.countReports(admin, "OPEN");
    await db.errorReport.createMany({
      data: Array.from({ length: 205 }, (_, i) => ({ userId: student.id, lectureId: lecture.id, part: "SUMMARY", message: `r${i}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)) })),
    });
    expect(await packs.countReports(admin, "OPEN")).toBe(before + 205);
    expect(await packs.countReports(student, "OPEN")).toBe(0);
    const newest = await db.errorReport.findFirstOrThrow({ where: { lectureId: lecture.id }, orderBy: { createdAt: "desc" } });
    await db.errorReport.update({ where: { id: newest.id }, data: { status: "RESOLVED" } });
    const resolved = await packs.listReports(admin, "ALL");
    expect(resolved[0].id).toBe(newest.id);
  });
});
