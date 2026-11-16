import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import { createSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { paths } from "@/lib/env";
import * as content from "@/lib/services/content";
import { GET as serveFile } from "@/app/api/files/[id]/route";
import { makeCourse, makeUser } from "./helpers/factory";

test("a download the browser abandons half-way (e.g. seeking in a video) causes no server error and closes the file", async () => {
  const admin = await makeUser("ADMIN");
  const course = await makeCourse();
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "L", published: true });
  const storedName = "d".repeat(32);
  fs.writeFileSync(path.join(paths.uploads, storedName), Buffer.alloc(8 * 1024 * 1024, 7));
  const file = await db.storedFile.create({ data: { storedName, originalName: "v.mp4", mime: "video/mp4", size: 8 * 1024 * 1024 } });
  await db.resource.create({ data: { lectureId: lecture.id, kind: "VIDEO", label: "V", fileId: file.id, videoFileId: file.id } });
  const cookie = `sh_session=${await createSession(admin.id)}`;

  const errors: unknown[] = [];
  const onError = (error: unknown) => errors.push(error);
  process.on("uncaughtException", onError);
  process.on("unhandledRejection", onError);
  try {
    for (let i = 0; i < 5; i++) {
      const res = await serveFile(new Request(`http://localhost:3000/api/files/${file.id}`, { headers: { cookie, range: "bytes=0-" } }), {
        params: Promise.resolve({ id: file.id }),
      });
      const reader = res.body!.getReader();
      const first = await reader.read();
      expect(first.value!.length).toBeGreaterThan(0);
      await reader.cancel();
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  } finally {
    process.off("uncaughtException", onError);
    process.off("unhandledRejection", onError);
  }
  expect(errors).toEqual([]);

  // and a full read still returns every byte
  const whole = await serveFile(new Request(`http://localhost:3000/api/files/${file.id}`, { headers: { cookie } }), { params: Promise.resolve({ id: file.id }) });
  expect((await whole.arrayBuffer()).byteLength).toBe(8 * 1024 * 1024);
});
