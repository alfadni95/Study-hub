import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { createSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { paths } from "@/lib/env";
import { adoptFile, storedPath } from "@/lib/files";
import * as content from "@/lib/services/content";
import { probe, transcodeVideo } from "@/lib/video";
import { GET as serveFile } from "@/app/api/files/[id]/route";
import { makeCourse, makeUser } from "./helpers/factory";

const fixture = (name: string) => path.join(import.meta.dirname, "fixtures", name);

async function videoResource(fixtureName: string, uploadName = fixtureName) {
  const admin = await makeUser("ADMIN");
  const course = await makeCourse();
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "L", published: true });
  const tmp = path.join(paths.tmp, `t-${Math.random().toString(36).slice(2)}.part`);
  fs.copyFileSync(fixture(fixtureName), tmp);
  const file = await adoptFile(tmp, uploadName);
  const resource = await db.resource.create({
    data: { lectureId: lecture.id, kind: "VIDEO", label: "Recording", fileId: file.id, status: "PROCESSING", progress: 0 },
  });
  return { admin, lecture, file, resource };
}
const reload = (id: string) =>
  db.resource.findUniqueOrThrow({ where: { id }, include: { file: true, videoFile: true, posterFile: true } });

describe("probe", () => {
  test("reads duration, size and codecs", async () => {
    const info = await probe(fixture("clip-big.mkv"));
    expect(info.width).toBe(1280);
    expect(info.height).toBe(960);
    expect(info.videoCodec).toBe("mpeg4");
    expect(Math.round(info.duration)).toBe(3);
    expect(info.webPlayable).toBe(false);
    expect((await probe(fixture("clip-web.mp4"))).webPlayable).toBe(true);
  });
});

describe("transcodeVideo", () => {
  test("a large non-web video becomes H.264 + AAC MP4, at most 720p, with a poster; the original is removed", async () => {
    const { resource, file } = await videoResource("clip-big.mkv");
    const originalPath = storedPath(file);
    await transcodeVideo({ resourceId: resource.id });
    const after = await reload(resource.id);
    expect(after.status).toBe("READY");
    expect(after.progress).toBeNull();
    expect(after.error).toBeNull();
    expect(Math.round(after.durationSec!)).toBe(3);

    const out = await probe(storedPath(after.videoFile!));
    expect([out.videoCodec, out.audioCodec]).toEqual(["h264", "aac"]);
    expect(out.height).toBe(720);
    expect(out.width).toBe(960);
    expect(after.videoFile!.mime).toBe("video/mp4");
    // "faststart": the index (moov) comes before the media data, so playback starts without downloading everything
    const bytes = fs.readFileSync(storedPath(after.videoFile!));
    expect(bytes.indexOf("moov")).toBeGreaterThan(0);
    expect(bytes.indexOf("moov")).toBeLessThan(bytes.indexOf("mdat"));

    expect(after.posterFile?.mime).toBe("image/jpeg");
    expect(fs.statSync(storedPath(after.posterFile!)).size).toBeGreaterThan(500);

    expect(fs.existsSync(originalPath)).toBe(false);
    expect(await db.storedFile.findUnique({ where: { id: file.id } })).toBeNull();
    expect(after.fileId).toBe(after.videoFileId);
  }, 60_000);

  test("with keepOriginal the uploaded file stays next to the compressed one", async () => {
    const { resource, file } = await videoResource("clip-big.mkv");
    await transcodeVideo({ resourceId: resource.id }, { keepOriginal: true });
    const after = await reload(resource.id);
    expect(after.fileId).toBe(file.id);
    expect(after.videoFileId).not.toBe(file.id);
    expect(fs.existsSync(storedPath(file))).toBe(true);
  }, 60_000);

  test("progress is reported while compressing", async () => {
    const { resource } = await videoResource("clip-big.mkv");
    const seen: number[] = [];
    await transcodeVideo({ resourceId: resource.id }, { onProgress: (pct) => void seen.push(pct) });
    expect(seen.length).toBeGreaterThan(0);
    expect(Math.max(...seen)).toBeLessThanOrEqual(100);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
  }, 60_000);

  test("a web-playable upload can be watched while the compressed version is prepared", async () => {
    const { resource, file, lecture } = await videoResource("clip-web.mp4");
    const student = await makeUser();
    const cookie = `sh_session=${await createSession(student.id)}`;
    let during: { status: string; videoFileId: string | null; httpStatus: number } | undefined;
    await transcodeVideo(
      { resourceId: resource.id },
      {
        onProgress: async () => {
          if (during) return;
          const row = await reload(resource.id);
          const res = await serveFile(new Request(`http://localhost:3000/api/files/${file.id}`, { headers: { cookie } }), {
            params: Promise.resolve({ id: file.id }),
          });
          during = { status: row.status, videoFileId: row.videoFileId, httpStatus: res.status };
        },
      },
    );
    expect(during).toEqual({ status: "PROCESSING", videoFileId: file.id, httpStatus: 200 });
    expect((await reload(resource.id)).status).toBe("READY");
    expect(lecture.id).toBeTruthy();
  }, 60_000);

  test("a file that is not a readable video ends FAILED with a message, and nothing is left in tmp", async () => {
    const { resource } = await videoResource("clip-web.mp4");
    const row = await reload(resource.id);
    fs.writeFileSync(storedPath(row.file!), Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from("ftypisom"), Buffer.alloc(2000)]));
    await expect(transcodeVideo({ resourceId: resource.id })).rejects.toThrow();
    const after = await reload(resource.id);
    expect(after.status).toBe("FAILED");
    expect(after.error).toBeTruthy();
    expect(after.videoFileId).toBeNull();
    expect(fs.readdirSync(paths.tmp).filter((n) => n.startsWith("video-"))).toEqual([]);
  }, 60_000);

  test("if compression fails for a playable upload, students keep the original instead of an error", async () => {
    const { resource, file } = await videoResource("clip-web.mp4");
    await expect(transcodeVideo({ resourceId: resource.id }, { ffmpeg: "/nonexistent/ffmpeg" })).rejects.toThrow();
    const after = await reload(resource.id);
    expect(after.status).toBe("READY");
    expect(after.videoFileId).toBe(file.id);
    expect(after.progress).toBeNull();
  }, 60_000);

  test("a resource deleted before its job runs is skipped quietly", async () => {
    await expect(transcodeVideo({ resourceId: "gone" })).resolves.toBeUndefined();
  });
});

describe("video files and deletion", () => {
  test("the compressed video and the poster are served to students; deleting the resource removes both", async () => {
    const { resource, admin } = await videoResource("clip-big.mkv");
    await transcodeVideo({ resourceId: resource.id });
    const after = await reload(resource.id);
    const student = await makeUser();
    const cookie = `sh_session=${await createSession(student.id)}`;
    for (const id of [after.videoFileId!, after.posterFileId!]) {
      const res = await serveFile(new Request(`http://localhost:3000/api/files/${id}`, { headers: { cookie, range: "bytes=0-9" } }), {
        params: Promise.resolve({ id }),
      });
      expect(res.status).toBe(206);
    }
    const files = [storedPath(after.videoFile!), storedPath(after.posterFile!)];
    await content.deleteResource(admin, resource.id);
    expect(files.map((f) => fs.existsSync(f))).toEqual([false, false]);
  }, 60_000);
});
