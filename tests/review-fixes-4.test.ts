// Fixes from the Phase 4 final review.
import { describe, expect, test } from "vitest";
import { db } from "@/lib/db";
import { FileRejectedError, jpegOrientation, stripJpegMetadata } from "@/lib/files";
import { search } from "@/lib/search";
import * as content from "@/lib/services/content";
import * as discussion from "@/lib/services/discussion";
import * as notifications from "@/lib/services/notifications";
import { makeCourse, makeUser } from "./helpers/factory";

const segment = (marker: number, body: Buffer) => Buffer.concat([Buffer.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff]), body]);
/** EXIF (big-endian TIFF) with IFD0: Orientation = `orientation`, plus a GPS pointer and the text "GPS-SECRET". */
function exif(orientation: number, littleEndian = false): Buffer {
  const u16 = (v: number) => { const b = Buffer.alloc(2); if (littleEndian) b.writeUInt16LE(v); else b.writeUInt16BE(v); return b; };
  const u32 = (v: number) => { const b = Buffer.alloc(4); if (littleEndian) b.writeUInt32LE(v); else b.writeUInt32BE(v); return b; };
  const tiff = Buffer.concat([
    Buffer.from(littleEndian ? "II" : "MM", "latin1"), u16(42), u32(8),
    u16(2), // two entries
    u16(0x0112), u16(3), u32(1), u16(orientation), u16(0), // Orientation SHORT
    u16(0x8825), u16(4), u32(1), u32(38), // GPS IFD pointer
    u32(0), // no next IFD
    Buffer.from("GPS-SECRET-24.71N", "latin1"),
  ]);
  return Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
}
const jpeg = (app1: Buffer) =>
  Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1")), segment(0xe1, app1), segment(0xda, Buffer.from([0, 1, 2])), Buffer.from([0x12, 0x34]), Buffer.from([0xff, 0xd9])]);

describe("photo metadata", () => {
  test("the orientation is kept so portrait photos stay upright; GPS is gone", () => {
    for (const littleEndian of [false, true]) {
      const input = jpeg(exif(6, littleEndian));
      expect(jpegOrientation(input)).toBe(6);
      const out = stripJpegMetadata(input);
      expect(out.includes(Buffer.from("GPS-SECRET", "latin1"))).toBe(false);
      expect(jpegOrientation(out)).toBe(6);
    }
  });

  test("upright photos lose the whole EXIF block", () => {
    const out = stripJpegMetadata(jpeg(exif(1)));
    expect(out.includes(Buffer.from("Exif", "latin1"))).toBe(false);
    expect(jpegOrientation(out)).toBeNull();
  });

  test("a JPEG whose segments cannot be read is refused instead of being stored with its EXIF", () => {
    const good = jpeg(exif(1));
    const junkBetween = Buffer.concat([good.subarray(0, 20), Buffer.from([0x00, 0x00]), good.subarray(20)]);
    const truncated = good.subarray(0, 40);
    for (const bad of [junkBetween, truncated]) expect(() => stripJpegMetadata(bad)).toThrow(FileRejectedError);
  });
});

describe("visibility of notifications and search", () => {
  test("a deactivated author gets no reply notification", async () => {
    const admin = await makeUser("ADMIN");
    const author = await makeUser();
    const replier = await makeUser();
    const course = await makeCourse();
    const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "L", published: true });
    const post = await discussion.createPost(author, { lectureId: lecture.id, text: "Q" });
    await db.user.update({ where: { id: author.id }, data: { active: false } });
    await discussion.createPost(replier, { lectureId: lecture.id, parentId: post.id, text: "A" });
    expect(await db.notification.count({ where: { userId: author.id, kind: "REPLY" } })).toBe(0);
  });

  test("notifications about a lecture that is now hidden are not listed or counted for students", async () => {
    const admin = await makeUser("ADMIN");
    const student = await makeUser();
    const course = await makeCourse();
    const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "Secret draft", published: true });
    expect(await notifications.unreadNotificationCount(student)).toBe(1);
    await content.saveLecture(admin, { id: lecture.id, courseId: course.id, number: 1, title: "Secret draft", published: false });
    expect(await notifications.unreadNotificationCount(student)).toBe(0);
    expect(await notifications.listNotifications(student)).toHaveLength(0);
    const hiddenHw = await db.assignment.create({ data: { courseId: course.id, title: "HW", dueAt: new Date(Date.now() + 3_600_000), published: true } });
    await notifications.ensureDeadlineNotifications(student);
    await db.assignment.update({ where: { id: hiddenHw.id }, data: { published: false } });
    expect(await notifications.listNotifications(student)).toHaveLength(0);
  });

  test("search follows the role: an ex-instructor who is now a student does not find draft lectures", async () => {
    const admin = await makeUser("ADMIN");
    const former = await makeUser("INSTRUCTOR");
    const course = await makeCourse([former.id]);
    await content.saveLecture(admin, { courseId: course.id, number: 1, title: "draftonlyword", published: false });
    expect((await search(former, "draftonlyword")).lectures).toHaveLength(1);
    await db.user.update({ where: { id: former.id }, data: { role: "STUDENT" } });
    expect((await search({ ...former, role: "STUDENT" }, "draftonlyword")).lectures).toHaveLength(0);
  });
});
