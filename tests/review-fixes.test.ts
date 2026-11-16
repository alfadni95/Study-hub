import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { createSession, ipFromForwarded, loginAllowed } from "@/lib/auth";
import { parseRiyadhLocal } from "@/lib/dates";
import { db } from "@/lib/db";
import { paths } from "@/lib/env";
import { cleanTmp } from "@/lib/files";
import * as assignments from "@/lib/services/assignments";
import * as content from "@/lib/services/content";
import { POST as upload } from "@/app/api/upload/route";
import { makeCourse, makeUser } from "./helpers/factory";

const PDF = Buffer.from("%PDF-1.7\nx\n%%EOF\n");

describe("upload target", () => {
  async function post(query: string, cookie: string) {
    const body = new FormData();
    body.append("file", new File([new Uint8Array(PDF)], "a.pdf"));
    return upload(new Request(`http://localhost:3000/api/upload?${query}`, { method: "POST", body, headers: { cookie, origin: "http://localhost:3000" } }));
  }

  test("an instructor cannot attach a file to another course's assignment by also naming their own lecture", async () => {
    const admin = await makeUser("ADMIN");
    const instructor = await makeUser("INSTRUCTOR");
    const mine = await makeCourse([instructor.id]);
    const theirs = await makeCourse();
    const lecture = await content.saveLecture(instructor, { courseId: mine.id, number: 1, title: "L", published: true });
    const foreign = await assignments.saveAssignment(admin, { courseId: theirs.id, title: "HW", dueAt: parseRiyadhLocal("2026-12-01T10:00"), published: true });
    const cookie = `sh_session=${await createSession(instructor.id)}`;
    const res = await post(`lectureId=${lecture.id}&assignmentId=${foreign.id}`, cookie);
    expect(res.status).toBe(400);
    expect(await db.assignmentAttachment.count({ where: { assignmentId: foreign.id } })).toBe(0);
    expect(await db.resource.count({ where: { lectureId: lecture.id } })).toBe(0);
    expect(fs.readdirSync(paths.uploads)).toEqual([]);
  });

  test("a request naming neither a lecture nor an assignment is refused", async () => {
    const admin = await makeUser("ADMIN");
    expect((await post("", `sh_session=${await createSession(admin.id)}`)).status).toBe(400);
  });
});

describe("client address behind a reverse proxy", () => {
  test("the address added by our own proxy (the last one) is used, not one the client typed", () => {
    expect(ipFromForwarded("6.6.6.6, 203.0.113.9")).toBe("203.0.113.9");
    expect(ipFromForwarded("203.0.113.9")).toBe("203.0.113.9");
    expect(ipFromForwarded(null)).toBe("unknown");
    expect(ipFromForwarded(" ")).toBe("unknown");
  });
});

describe("login attempts", () => {
  test("the 6th attempt for one email from one address is blocked", () => {
    const email = `a${Math.random()}@example.com`;
    for (let i = 0; i < 5; i++) expect(loginAllowed("1.1.1.1", email)).toBe(true);
    expect(loginAllowed("1.1.1.1", email)).toBe(false);
  });

  test("changing address on every attempt still stops after 20 attempts on one email", () => {
    const email = `b${Math.random()}@example.com`;
    for (let i = 0; i < 20; i++) expect(loginAllowed(`10.0.0.${i}`, email)).toBe(true);
    expect(loginAllowed("10.0.9.9", email)).toBe(false);
  });
});

describe("startup housekeeping", () => {
  test("leftover partial uploads and conversion folders in tmp are removed", async () => {
    fs.writeFileSync(path.join(paths.tmp, "abc.part"), "partial");
    fs.mkdirSync(path.join(paths.tmp, "convert-123"));
    fs.writeFileSync(path.join(paths.tmp, "convert-123", "input.pptx"), "x");
    await cleanTmp();
    expect(fs.readdirSync(paths.tmp)).toEqual([]);
  });
});

describe("long uploads", () => {
  test("the preload script removes Node's 5-minute limit on receiving a request", () => {
    const before = http.createServer();
    expect(before.requestTimeout).toBe(300_000);
    before.close();
    createRequire(import.meta.url)("../scripts/long-uploads.cjs");
    const after = http.createServer();
    expect(after.requestTimeout).toBe(0);
    expect(after.headersTimeout).toBeGreaterThan(0); // slow-header protection stays
    after.close();
  });
});
