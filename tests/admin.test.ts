import fs from "node:fs";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { describe, expect, test } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { createSession } from "@/lib/auth";
import { backupDue, backupPath, createBackup, listBackups, pruneBackups } from "@/lib/backup";
import { db } from "@/lib/db";
import { paths } from "@/lib/env";
import { diskUsage, storageSummary, uploadsInProgress } from "@/lib/services/admin";
import * as content from "@/lib/services/content";
import { GET as downloadBackup } from "@/app/api/admin/backups/[name]/route";
import { makeCourse, makeUser } from "./helpers/factory";

describe("storage panel", () => {
  test("disk usage percent and the 80% warning", () => {
    expect(diskUsage(100, 50)).toEqual({ total: 100, free: 50, usedPercent: 50, warning: false });
    expect(diskUsage(100, 20)).toEqual({ total: 100, free: 20, usedPercent: 80, warning: false });
    expect(diskUsage(1000, 199)).toEqual({ total: 1000, free: 199, usedPercent: 80, warning: true });
    expect(diskUsage(100, 5).warning).toBe(true);
    expect(diskUsage(0, 0)).toEqual({ total: 0, free: 0, usedPercent: 0, warning: false });
  });

  test("space is split into videos and other files", async () => {
    const before = await storageSummary();
    await db.storedFile.create({ data: { storedName: "a".repeat(32), originalName: "v.mp4", mime: "video/mp4", size: 3_000_000_000 } });
    await db.storedFile.create({ data: { storedName: "b".repeat(32), originalName: "s.pdf", mime: "application/pdf", size: 1000 } });
    await db.storedFile.create({ data: { storedName: "c".repeat(32), originalName: "p.jpg", mime: "image/jpeg", size: 500 } });
    const after = await storageSummary();
    expect(after.videoBytes - before.videoBytes).toBe(3_000_000_000);
    expect(after.otherBytes - before.otherBytes).toBe(1500);
    expect(after.databaseBytes).toBeGreaterThan(0);
    expect(after.disk.total).toBeGreaterThan(0);
  });
  test("uploads in progress lists only unfinished uploads, newest first", async () => {
    const admin = await makeUser("ADMIN");
    const course = await makeCourse();
    const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "L", published: true });
    const resource = await db.resource.create({ data: { lectureId: lecture.id, kind: "VIDEO", label: "Done" } });
    const base = { userId: admin.id, lectureId: lecture.id, size: 14_000_000 };
    await db.upload.create({ data: { ...base, originalName: "finished.mp4", tmpName: "upload-" + "1".repeat(32) + ".part", resourceId: resource.id } });
    const older = await db.upload.create({ data: { ...base, originalName: "older.mp4", tmpName: "upload-" + "2".repeat(32) + ".part", updatedAt: new Date(Date.now() - 60_000) } });
    const newer = await db.upload.create({ data: { ...base, originalName: "newer.mp4", tmpName: "upload-" + "3".repeat(32) + ".part" } });
    const listed = (await uploadsInProgress()).filter((u) => u.lectureId === lecture.id);
    expect(listed.map((u) => u.id)).toEqual([newer.id, older.id]);
    expect(listed[0].user.name).toBe(admin.name);
  });
});

describe("backups", () => {
  const at = (iso: string) => new Date(iso);

  test("a backup is a complete, readable copy of the database", async () => {
    const user = await makeUser();
    const name = await createBackup(at("2026-11-20T00:30:00Z"));
    expect(name).toBe("db-2026-11-20-0330.sqlite"); // Riyadh time
    const copy = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: `file:${path.join(paths.backups, name)}` }) });
    expect((await copy.user.findUnique({ where: { id: user.id } }))?.email).toBe(user.email);
    await copy.$disconnect();
  });

  test("only the 7 newest backups are kept", async () => {
    for (let day = 1; day <= 9; day++) fs.writeFileSync(path.join(paths.backups, `db-2026-10-0${day}-0300.sqlite`), "x");
    fs.writeFileSync(path.join(paths.backups, "keep-me.txt"), "not a backup");
    await pruneBackups();
    const names = (await listBackups()).map((b) => b.name);
    expect(names).toHaveLength(7);
    expect(names).toEqual([...names].sort().reverse()); // newest first
    expect(names).toContain("db-2026-10-09-0300.sqlite");
    for (const old of ["db-2026-10-01-0300.sqlite", "db-2026-10-02-0300.sqlite", "db-2026-10-03-0300.sqlite"]) {
      expect(names).not.toContain(old);
      expect(fs.existsSync(path.join(paths.backups, old))).toBe(false);
    }
    expect(fs.existsSync(path.join(paths.backups, "keep-me.txt"))).toBe(true);
  });

  test("a nightly backup is due once per Riyadh day, from 03:00", () => {
    expect(backupDue(at("2026-11-20T23:30:00Z"), [])).toBe(false); // 02:30 in Riyadh
    expect(backupDue(at("2026-11-21T00:05:00Z"), [])).toBe(true); // 03:05 in Riyadh
    expect(backupDue(at("2026-11-21T10:00:00Z"), ["db-2026-11-21-0305.sqlite"])).toBe(false);
    expect(backupDue(at("2026-11-21T10:00:00Z"), ["db-2026-11-20-0305.sqlite"])).toBe(true);
  });

  test("only real backup names resolve to a file", async () => {
    const name = await createBackup(at("2026-11-22T01:00:00Z"));
    expect(backupPath(name)).toBe(path.join(paths.backups, name));
    for (const bad of ["../db.sqlite", "db.sqlite", "db-2026-11-22-0400.sqlite/../../db.sqlite", "keep-me.txt", "db-2099-01-01-0000.sqlite", ""]) {
      expect(backupPath(bad)).toBeNull();
    }
  });

  test("download: admin gets the file; instructor, student and anonymous do not", async () => {
    const name = await createBackup(at("2026-11-23T01:00:00Z"));
    const get = async (cookie?: string, file = name) =>
      downloadBackup(new Request(`http://localhost:3000/api/admin/backups/${file}`, { headers: cookie ? { cookie } : {} }), {
        params: Promise.resolve({ name: file }),
      });
    const cookie = async (role: "ADMIN" | "INSTRUCTOR" | "STUDENT") => `sh_session=${await createSession((await makeUser(role)).id)}`;
    const ok = await get(await cookie("ADMIN"));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-disposition")).toBe(`attachment; filename="${name}"`);
    expect(Buffer.from(await ok.arrayBuffer()).subarray(0, 15).toString()).toBe("SQLite format 3");
    expect((await get(await cookie("INSTRUCTOR"))).status).toBe(404);
    expect((await get(await cookie("STUDENT"))).status).toBe(404);
    expect((await get()).status).toBe(401);
    expect((await get(await cookie("ADMIN"), "..%2Fdb.sqlite")).status).toBe(404);
  });
});
