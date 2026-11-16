import { describe, expect, test } from "vitest";
import { createSession } from "@/lib/auth";
import { db } from "@/lib/db";
import * as content from "@/lib/services/content";
import { homeData } from "@/lib/services/home";
import { lectureWatched, mediaPositions, saveDocumentPage, saveMediaProgress, setPlaybackSpeed } from "@/lib/services/study";
import { POST as progressRoute } from "@/app/api/progress/route";
import { makeCourse, makeUser } from "./helpers/factory";

async function setup() {
  const admin = await makeUser("ADMIN");
  const student = await makeUser();
  const course = await makeCourse();
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 7, title: "Filters", published: true });
  const video = await db.resource.create({ data: { lectureId: lecture.id, kind: "VIDEO", label: "Recording", durationSec: 3000 } });
  const audio = await db.resource.create({ data: { lectureId: lecture.id, kind: "AUDIO", label: "Audio", position: 1 } });
  const doc = await db.resource.create({ data: { lectureId: lecture.id, kind: "DOCUMENT", label: "Slides", position: 2 } });
  return { admin, student, course, lecture, video, audio, doc };
}

describe("resume position", () => {
  test("a student who leaves at 23:41 comes back to 23:41", async () => {
    const { student, video, lecture } = await setup();
    await saveMediaProgress(student, video.id, 23 * 60 + 41, 3000);
    const positions = await mediaPositions(student, lecture.id);
    expect(positions[video.id]).toEqual({ position: 1421, duration: 3000 });
  });

  test("the latest save wins and each student has their own position", async () => {
    const { student, video, lecture } = await setup();
    const other = await makeUser();
    await saveMediaProgress(student, video.id, 100, 3000);
    await saveMediaProgress(student, video.id, 250.5, 3000);
    await saveMediaProgress(other, video.id, 900, 3000);
    expect((await mediaPositions(student, lecture.id))[video.id].position).toBe(250.5);
    expect((await mediaPositions(other, lecture.id))[video.id].position).toBe(900);
    expect(await db.mediaProgress.count({ where: { resourceId: video.id } })).toBe(2);
  });

  test("audio positions are saved the same way; a student with no saves gets nothing", async () => {
    const { student, audio, lecture } = await setup();
    expect(await mediaPositions(student, lecture.id)).toEqual({});
    await saveMediaProgress(student, audio.id, 61, 600);
    expect((await mediaPositions(student, lecture.id))[audio.id]).toEqual({ position: 61, duration: 600 });
  });

  test("positions are kept inside the recording; nonsense values are refused", async () => {
    const { student, video, lecture } = await setup();
    await saveMediaProgress(student, video.id, 5000, 3000);
    expect((await mediaPositions(student, lecture.id))[video.id].position).toBe(3000);
    for (const [position, duration] of [[-1, 3000], [Number.NaN, 3000], [10, 0], [10, Number.POSITIVE_INFINITY]]) {
      await expect(saveMediaProgress(student, video.id, position, duration)).rejects.toThrow();
    }
  });

  test("a document, an unknown resource, or a hidden lecture cannot take a media position", async () => {
    const { student, admin, video, doc, lecture } = await setup();
    await expect(saveMediaProgress(student, doc.id, 10, 100)).rejects.toThrow();
    await expect(saveMediaProgress(student, "nope", 10, 100)).rejects.toThrow();
    await db.lecture.update({ where: { id: lecture.id }, data: { published: false } });
    await expect(saveMediaProgress(student, video.id, 10, 100)).rejects.toThrow();
    await expect(saveMediaProgress(admin, video.id, 10, 100)).resolves.toBeUndefined();
  });
});

describe("POST /api/progress", () => {
  const call = (body: object, headers: Record<string, string>) =>
    progressRoute(new Request("http://localhost:3000/api/progress", { method: "POST", body: JSON.stringify(body), headers }));

  test("saves for the logged-in student; refuses anonymous, other origins and bad input", async () => {
    const { student, video, lecture } = await setup();
    const cookie = `sh_session=${await createSession(student.id)}`;
    const origin = "http://localhost:3000";
    expect((await call({ resourceId: video.id, position: 77, duration: 3000 }, { cookie, origin })).status).toBe(204);
    expect((await mediaPositions(student, lecture.id))[video.id].position).toBe(77);
    expect((await call({ resourceId: video.id, position: 99, duration: 3000 }, { origin })).status).toBe(401);
    expect((await call({ resourceId: video.id, position: 99, duration: 3000 }, { cookie, origin: "https://evil.example" })).status).toBe(403);
    expect((await call({ resourceId: video.id, position: "x" }, { cookie, origin })).status).toBe(400);
    expect((await call({ resourceId: "nope", position: 1, duration: 2 }, { cookie, origin })).status).toBe(404);
    expect((await mediaPositions(student, lecture.id))[video.id].position).toBe(77);
  });
});

describe("playback speed", () => {
  test("is saved on the user, so it follows them to other devices", async () => {
    const { student } = await setup();
    await setPlaybackSpeed(student, 1.75);
    expect((await db.user.findUniqueOrThrow({ where: { id: student.id } })).playbackSpeed).toBe(1.75);
  });
  test("only the offered speeds are accepted", async () => {
    const { student } = await setup();
    for (const speed of [0.75, 1, 1.25, 1.5, 1.75, 2]) await expect(setPlaybackSpeed(student, speed)).resolves.toBeUndefined();
    for (const speed of [0, 3, 1.1, Number.NaN]) await expect(setPlaybackSpeed(student, speed)).rejects.toThrow();
  });
});

describe("watched bar on lecture cards", () => {
  test("is the fraction of the lecture's main recording the student has reached (video before audio)", async () => {
    const { student, video, audio, lecture } = await setup();
    expect(await lectureWatched(student, [lecture.id])).toEqual({});
    await saveMediaProgress(student, audio.id, 300, 600);
    expect((await lectureWatched(student, [lecture.id]))[lecture.id]).toBeCloseTo(0.5);
    await saveMediaProgress(student, video.id, 750, 3000);
    expect((await lectureWatched(student, [lecture.id]))[lecture.id]).toBeCloseTo(0.25);
  });
});

describe("home: continue", () => {
  const now = new Date();
  test("offers the recording the student touched last, with its time", async () => {
    const { student, video, doc, lecture } = await setup();
    await saveDocumentPage(student, doc.id, 4);
    await new Promise((r) => setTimeout(r, 15));
    await saveMediaProgress(student, video.id, 1421, 3000);
    expect((await homeData(student, now)).resume).toMatchObject({
      lectureId: lecture.id, lectureNumber: 7, kind: "VIDEO", position: 1421, duration: 3000, page: null,
    });
  });
  test("offers the document page when that was touched last", async () => {
    const { student, video, doc } = await setup();
    await saveMediaProgress(student, video.id, 1421, 3000);
    await new Promise((r) => setTimeout(r, 15));
    await saveDocumentPage(student, doc.id, 4);
    expect((await homeData(student, now)).resume).toMatchObject({ kind: "DOCUMENT", page: 4, position: null });
  });
  test("a recording of a lecture that was hidden again is not offered", async () => {
    const { student, video, lecture } = await setup();
    await saveMediaProgress(student, video.id, 50, 3000);
    await db.lecture.update({ where: { id: lecture.id }, data: { published: false } });
    expect((await homeData(student, now)).resume).toBeNull();
  });
});
