// Joining a lecture's video parts into one video (button on the lecture's management page).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { ForbiddenError } from "@/lib/auth";
import { db } from "@/lib/db";
import { paths } from "@/lib/env";
import { ValidationError } from "@/lib/errors";
import { adoptFile, storedPath } from "@/lib/files";
import * as content from "@/lib/services/content";
import { startVideoMerge } from "@/lib/services/videoMerge";
import { probe } from "@/lib/video";
import { mergeVideoParts } from "@/lib/videoMerge";
import { makeCourse, makeUser } from "./helpers/factory";

type Clip = { width?: number; height?: number; seconds?: number; audio?: boolean; rate?: number };

/** A compressed-looking part (H.264 + AAC MP4) stored like the site stores one. */
async function part(lectureId: string, position: number, clip: Clip = {}) {
  const { width = 320, height = 240, seconds = 2, audio = true, rate = 25 } = clip;
  const file = path.join(paths.tmp, `clip-${Math.random().toString(36).slice(2)}.mp4`);
  execFileSync("ffmpeg", [
    "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", `testsrc2=size=${width}x${height}:rate=${rate}:duration=${seconds}`,
    ...(audio ? ["-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`] : []),
    "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
    ...(audio ? ["-c:a", "aac", "-ac", "2"] : []),
    "-movflags", "+faststart", file,
  ]);
  const stored = await adoptFile(file, `part${position}.mp4`);
  return db.resource.create({
    data: { lectureId, kind: "VIDEO", label: `Part ${position}`, position, fileId: stored.id, videoFileId: stored.id, status: "READY", durationSec: seconds },
  });
}

async function setup() {
  const admin = await makeUser("ADMIN");
  const instructor = await makeUser("INSTRUCTOR");
  const student = await makeUser();
  const course = await makeCourse([instructor.id]);
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "Recording", published: true });
  return { admin, instructor, student, lecture };
}
const filePaths = async (ids: (string | null)[]) =>
  (await db.storedFile.findMany({ where: { id: { in: ids.filter((id): id is string => Boolean(id)) } } })).map((f) => storedPath(f));

describe("starting a merge", () => {
  test("joins the lecture's videos in the order shown: the first part becomes the video, the job lists the others", async () => {
    const s = await setup();
    const second = await part(s.lecture.id, 2);
    const first = await part(s.lecture.id, 1);
    const job = await startVideoMerge(s.instructor, s.lecture.id);
    expect(job.type).toBe("merge-videos");
    expect(JSON.parse(job.payload)).toEqual({ resourceId: first.id, partIds: second.id });
    const target = await db.resource.findUniqueOrThrow({ where: { id: first.id } });
    expect([target.status, target.progress]).toEqual(["PROCESSING", 0]);
    expect(target.videoFileId).toBe(first.videoFileId); // students keep watching part 1 meanwhile
  });

  test("needs two ready videos; only staff of the course can start it", async () => {
    const s = await setup();
    await part(s.lecture.id, 1);
    await expect(startVideoMerge(s.admin, s.lecture.id)).rejects.toBeInstanceOf(ValidationError);
    const second = await part(s.lecture.id, 2);
    await expect(startVideoMerge(s.student, s.lecture.id)).rejects.toBeInstanceOf(ForbiddenError);
    await db.resource.update({ where: { id: second.id }, data: { status: "PROCESSING" } });
    await expect(startVideoMerge(s.admin, s.lecture.id)).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("the merge job", () => {
  test("parts in the same format are joined without re-encoding; the other parts and old files are removed", async () => {
    const s = await setup();
    const first = await part(s.lecture.id, 1, { seconds: 2 });
    const second = await part(s.lecture.id, 2, { seconds: 3 });
    const oldFiles = await filePaths([first.videoFileId, second.videoFileId]);
    const job = await startVideoMerge(s.admin, s.lecture.id);
    await mergeVideoParts(JSON.parse(job.payload));

    const merged = await db.resource.findUniqueOrThrow({ where: { id: first.id }, include: { videoFile: true } });
    expect([merged.status, merged.progress, merged.error, merged.label]).toEqual(["READY", null, null, "Part 1"]);
    expect(Math.round(merged.durationSec!)).toBe(5);
    expect(merged.fileId).toBe(merged.videoFileId);
    const info = await probe(storedPath(merged.videoFile!));
    expect(Math.round(info.duration)).toBe(5);
    expect([info.width, info.height, info.videoCodec, info.audioCodec]).toEqual([320, 240, "h264", "aac"]);
    expect(await db.resource.findUnique({ where: { id: second.id } })).toBeNull();
    for (const file of oldFiles) expect(fs.existsSync(file)).toBe(false);
    expect(await db.storedFile.count({ where: { id: { in: [first.videoFileId!, second.videoFileId!] } } })).toBe(0);
  });

  test("parts in different formats (size, frame rate, one without sound) are re-encoded to the first part's size", async () => {
    const s = await setup();
    const first = await part(s.lecture.id, 1, { width: 320, height: 240, seconds: 2 });
    await part(s.lecture.id, 2, { width: 640, height: 360, seconds: 2, audio: false, rate: 30 });
    const progress: number[] = [];
    const job = await startVideoMerge(s.admin, s.lecture.id);
    await mergeVideoParts(JSON.parse(job.payload), { onProgress: (p) => void progress.push(p) });
    const merged = await db.resource.findUniqueOrThrow({ where: { id: first.id }, include: { videoFile: true } });
    expect(merged.status).toBe("READY");
    const info = await probe(storedPath(merged.videoFile!));
    expect(Math.round(info.duration)).toBe(4);
    expect([info.width, info.height, info.videoCodec, info.audioCodec]).toEqual([320, 240, "h264", "aac"]);
    expect(progress.length).toBeGreaterThan(0);
  });

  test("if joining fails nothing is lost: the parts stay and the reason is kept on the first one", async () => {
    const s = await setup();
    const first = await part(s.lecture.id, 1);
    const second = await part(s.lecture.id, 2);
    const job = await startVideoMerge(s.admin, s.lecture.id);
    const [broken] = await filePaths([second.videoFileId]);
    fs.writeFileSync(broken, "not a video");
    await expect(mergeVideoParts(JSON.parse(job.payload))).rejects.toThrow();
    const after = await db.resource.findUniqueOrThrow({ where: { id: first.id } });
    expect([after.status, after.progress, after.videoFileId]).toEqual(["READY", null, first.videoFileId]);
    expect(after.error).toMatch(/^merge failed/);
    expect(await db.resource.findUnique({ where: { id: second.id } })).not.toBeNull();
    expect(fs.existsSync((await filePaths([first.videoFileId]))[0])).toBe(true);
  });

  test("a part deleted while waiting stops the merge without touching the rest", async () => {
    const s = await setup();
    const first = await part(s.lecture.id, 1);
    const second = await part(s.lecture.id, 2);
    const job = await startVideoMerge(s.admin, s.lecture.id);
    await content.deleteResource(s.admin, second.id);
    await expect(mergeVideoParts(JSON.parse(job.payload))).rejects.toThrow();
    const after = await db.resource.findUniqueOrThrow({ where: { id: first.id } });
    expect([after.status, after.videoFileId]).toEqual(["READY", first.videoFileId]);
  });
});
