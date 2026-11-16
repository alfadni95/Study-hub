import fs from "node:fs";
import { expect, test } from "vitest";

// Must be set before the environment is first read (it is parsed lazily, once).
process.env.MAX_UPLOAD_MB = "0.1";

import { createSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { paths } from "@/lib/env";
import * as content from "@/lib/services/content";
import { POST as upload } from "@/app/api/upload/route";
import { makeCourse, makeUser } from "./helpers/factory";

test("a file over MAX_UPLOAD_MB → 413, no resource, nothing left in tmp or uploads", async () => {
  const admin = await makeUser("ADMIN");
  const course = await makeCourse();
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "L1", published: true });
  const big = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(300_000)]);
  const body = new FormData();
  body.append("file", new File([new Uint8Array(big)], "big.pdf"));
  const res = await upload(
    new Request(`http://localhost:3000/api/upload?lectureId=${lecture.id}`, {
      method: "POST",
      body,
      headers: { cookie: `sh_session=${await createSession(admin.id)}`, origin: "http://localhost:3000" },
    }),
  );
  expect(res.status).toBe(413);
  expect(await db.resource.count({ where: { lectureId: lecture.id } })).toBe(0);
  expect(fs.readdirSync(paths.tmp)).toEqual([]);
  expect(fs.readdirSync(paths.uploads)).toEqual([]);
});
