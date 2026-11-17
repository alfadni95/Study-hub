import fs from "node:fs";
import { describe, expect, test } from "vitest";
import { createSession, ForbiddenError } from "@/lib/auth";
import { db } from "@/lib/db";
import { FileRejectedError, FileTooLargeError, storedPath, stripJpegMetadata } from "@/lib/files";
import * as content from "@/lib/services/content";
import * as discussion from "@/lib/services/discussion";
import { GET as fileRoute } from "@/app/api/files/[id]/route";
import { makeCourse, makeUser } from "./helpers/factory";

async function setup() {
  const admin = await makeUser("ADMIN");
  const instructor = await makeUser("INSTRUCTOR");
  const outsider = await makeUser("INSTRUCTOR");
  const a = await makeUser();
  const b = await makeUser();
  const course = await makeCourse([instructor.id]);
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "Sampling", published: true });
  return { admin, instructor, outsider, a, b, course, lecture };
}

const segment = (marker: number, body: Buffer) => Buffer.concat([Buffer.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff]), body]);
/** A tiny (not decodable) JPEG-shaped buffer: SOI, APP0 JFIF, APP1 Exif with fake GPS, COM, SOS + data, EOI. */
function jpegWithExif(): Buffer {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1")),
    segment(0xe1, Buffer.from("Exif\0\0GPS 24.7136N 46.6753E", "latin1")),
    segment(0xfe, Buffer.from("taken at home", "latin1")),
    segment(0xda, Buffer.from([0, 1, 2, 3])),
    Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56]),
    Buffer.from([0xff, 0xd9]),
  ]);
}
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const fileGet = async (fileId: string, userId: string) =>
  (await fileRoute(new Request(`http://localhost:3000/api/files/${fileId}`, { headers: { cookie: `sh_session=${await createSession(userId)}` } }), { params: Promise.resolve({ id: fileId }) })).status;

describe("posting", () => {
  test("everyone who can see the lecture can post; replies only go under a top-level post", async () => {
    const s = await setup();
    const post = await discussion.createPost(s.a, { lectureId: s.lecture.id, text: "Why $2f_{max}$?" });
    const reply = await discussion.createPost(s.b, { lectureId: s.lecture.id, parentId: post.id, text: "Nyquist." });
    expect(reply.parentId).toBe(post.id);
    await expect(discussion.createPost(s.a, { lectureId: s.lecture.id, parentId: reply.id, text: "deeper" })).rejects.toThrow();
    await db.lecture.update({ where: { id: s.lecture.id }, data: { published: false } });
    await expect(discussion.createPost(s.a, { lectureId: s.lecture.id, text: "hidden" })).rejects.toBeInstanceOf(content.NotFoundError);
    await expect(discussion.createPost(s.instructor, { lectureId: s.lecture.id, text: "staff can" })).resolves.toBeTruthy();
  });

  test("text over 5000 characters or empty is refused", async () => {
    const s = await setup();
    await expect(discussion.createPost(s.a, { lectureId: s.lecture.id, text: "x".repeat(5001) })).rejects.toThrow();
    await expect(discussion.createPost(s.a, { lectureId: s.lecture.id, text: "   " })).rejects.toThrow();
  });

  test("rate limit: the 21st post within 10 minutes is refused", async () => {
    const s = await setup();
    for (let i = 0; i < 20; i++) await discussion.createPost(s.a, { lectureId: s.lecture.id, text: `post ${i}` });
    await expect(discussion.createPost(s.a, { lectureId: s.lecture.id, text: "one more" })).rejects.toBeInstanceOf(discussion.RateLimitedError);
    await expect(discussion.createPost(s.b, { lectureId: s.lecture.id, text: "someone else" })).resolves.toBeTruthy();
  });

  test("a post shared from a note keeps its anchor", async () => {
    const s = await setup();
    const resource = await db.resource.create({ data: { lectureId: s.lecture.id, kind: "VIDEO", label: "Rec" } });
    const post = await discussion.createPost(s.a, { lectureId: s.lecture.id, text: "see here", anchor: { resourceId: resource.id, timeSec: 754 } });
    expect(post).toMatchObject({ resourceId: resource.id, timeSec: 754, page: null });
    const other = await db.resource.create({ data: { lectureId: (await content.saveLecture(s.admin, { courseId: s.course.id, number: 2, title: "Other", published: true })).id, kind: "VIDEO", label: "X" } });
    await expect(discussion.createPost(s.a, { lectureId: s.lecture.id, text: "wrong", anchor: { resourceId: other.id, timeSec: 1 } })).rejects.toThrow();
  });
});

describe("editing and moderation", () => {
  test("authors edit and delete their own posts; others cannot", async () => {
    const s = await setup();
    const post = await discussion.createPost(s.a, { lectureId: s.lecture.id, text: "first" });
    await expect(discussion.updatePost(s.b, post.id, "hacked")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(discussion.deletePost(s.b, post.id)).rejects.toBeInstanceOf(ForbiddenError);
    const edited = await discussion.updatePost(s.a, post.id, "first, edited");
    expect(edited.text).toBe("first, edited");
    expect(edited.editedAt).not.toBeNull();
    await discussion.deletePost(s.a, post.id);
    expect(await db.post.findUnique({ where: { id: post.id } })).toBeNull();
  });

  test("staff of the course pin and delete; an instructor of another course cannot", async () => {
    const s = await setup();
    const post = await discussion.createPost(s.a, { lectureId: s.lecture.id, text: "pin me" });
    await expect(discussion.setPinned(s.outsider, post.id, true)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(discussion.setPinned(s.b, post.id, true)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(discussion.deletePost(s.outsider, post.id)).rejects.toBeInstanceOf(ForbiddenError);
    await discussion.setPinned(s.instructor, post.id, true);
    expect((await db.post.findUniqueOrThrow({ where: { id: post.id } })).pinned).toBe(true);
    await discussion.deletePost(s.instructor, post.id);
    const other = await discussion.createPost(s.a, { lectureId: s.lecture.id, text: "admin deletes" });
    await discussion.deletePost(s.admin, other.id);
    expect(await db.post.count({ where: { lectureId: s.lecture.id } })).toBe(0);
  });

  test("the question's author or staff accept one reply; accepting again clears it", async () => {
    const s = await setup();
    const question = await discussion.createPost(s.a, { lectureId: s.lecture.id, text: "How?", isQuestion: true });
    const r1 = await discussion.createPost(s.b, { lectureId: s.lecture.id, parentId: question.id, text: "Like this" });
    const r2 = await discussion.createPost(s.instructor, { lectureId: s.lecture.id, parentId: question.id, text: "Or this" });
    await expect(discussion.acceptReply(s.b, r1.id)).rejects.toBeInstanceOf(ForbiddenError);
    await discussion.acceptReply(s.a, r1.id);
    expect((await db.post.findUniqueOrThrow({ where: { id: question.id } })).acceptedReplyId).toBe(r1.id);
    await discussion.acceptReply(s.instructor, r2.id);
    expect((await db.post.findUniqueOrThrow({ where: { id: question.id } })).acceptedReplyId).toBe(r2.id);
    await discussion.acceptReply(s.instructor, r2.id);
    expect((await db.post.findUniqueOrThrow({ where: { id: question.id } })).acceptedReplyId).toBeNull();
    const plain = await discussion.createPost(s.a, { lectureId: s.lecture.id, text: "Not a question" });
    const r3 = await discussion.createPost(s.b, { lectureId: s.lecture.id, parentId: plain.id, text: "ok" });
    await expect(discussion.acceptReply(s.a, r3.id)).rejects.toThrow();
  });

  test("list order: pinned first, then newest; replies oldest first", async () => {
    const s = await setup();
    const old = await discussion.createPost(s.a, { lectureId: s.lecture.id, text: "old" });
    const pinned = await discussion.createPost(s.a, { lectureId: s.lecture.id, text: "pinned" });
    const newest = await discussion.createPost(s.a, { lectureId: s.lecture.id, text: "newest" });
    await db.post.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 3000) } });
    await db.post.update({ where: { id: pinned.id }, data: { createdAt: new Date(Date.now() - 2000) } });
    await discussion.setPinned(s.admin, pinned.id, true);
    const first = await discussion.createPost(s.b, { lectureId: s.lecture.id, parentId: old.id, text: "r1" });
    const second = await discussion.createPost(s.a, { lectureId: s.lecture.id, parentId: old.id, text: "r2" });
    await db.post.update({ where: { id: first.id }, data: { createdAt: new Date(Date.now() - 1000) } });
    const list = await discussion.listPosts(s.b, s.lecture.id);
    expect(list.map((p) => p.id)).toEqual([pinned.id, newest.id, old.id]);
    expect(list[2].replies.map((r) => r.id)).toEqual([first.id, second.id]);
    expect(list[2].replies[0]).toMatchObject({ canEdit: true, canModerate: false });
    expect(list[2]).toMatchObject({ canEdit: false, canModerate: false, author: { name: expect.any(String) } });
  });
});

describe("images", () => {
  test("stripJpegMetadata removes EXIF and comments and keeps the rest", () => {
    const input = jpegWithExif();
    const out = stripJpegMetadata(input);
    expect(out.includes(Buffer.from([0xff, 0xe1]))).toBe(false);
    expect(out.includes(Buffer.from("GPS", "latin1"))).toBe(false);
    expect(out.includes(Buffer.from("taken at home", "latin1"))).toBe(false);
    expect(out.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect(out.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    expect(out.includes(Buffer.from("JFIF", "latin1"))).toBe(true);
    expect(out.includes(Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56]))).toBe(true);
    expect(stripJpegMetadata(PNG)).toEqual(PNG);
  });

  test("a posted JPEG is stored without its EXIF", async () => {
    const s = await setup();
    const post = await discussion.createPost(s.a, { lectureId: s.lecture.id, text: "my working", image: { buffer: jpegWithExif(), name: "IMG_1.JPG" } });
    const file = await db.storedFile.findUniqueOrThrow({ where: { id: post.imageFileId! } });
    const stored = fs.readFileSync(storedPath(file));
    expect(stored.includes(Buffer.from("GPS", "latin1"))).toBe(false);
    expect(file.mime).toBe("image/jpeg");
  });

  test("non-image refused, too large refused, WebP accepted", async () => {
    const s = await setup();
    const pdf = Buffer.from("%PDF-1.7\n%%EOF\n");
    await expect(discussion.createPost(s.a, { lectureId: s.lecture.id, text: "x", image: { buffer: pdf, name: "a.jpg" } })).rejects.toBeInstanceOf(FileRejectedError);
    const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
    await expect(discussion.createPost(s.a, { lectureId: s.lecture.id, text: "x", image: { buffer: big, name: "a.png" } })).rejects.toBeInstanceOf(FileTooLargeError);
    const webp = Buffer.concat([Buffer.from("RIFF\x10\0\0\0WEBPVP8 ", "latin1"), Buffer.alloc(32)]);
    await expect(discussion.createPost(s.a, { lectureId: s.lecture.id, text: "x", image: { buffer: webp, name: "a.webp" } })).resolves.toBeTruthy();
    expect(await db.post.count({ where: { lectureId: s.lecture.id } })).toBe(1);
  });

  test("post images follow lecture visibility", async () => {
    const s = await setup();
    const post = await discussion.createPost(s.a, { lectureId: s.lecture.id, text: "pic", image: { buffer: PNG, name: "p.png" } });
    expect(await fileGet(post.imageFileId!, s.b.id)).toBe(200);
    await db.lecture.update({ where: { id: s.lecture.id }, data: { published: false } });
    expect(await fileGet(post.imageFileId!, s.b.id)).toBe(404);
    expect(await fileGet(post.imageFileId!, s.admin.id)).toBe(200);
  });

  test("deleting a post removes its replies and image files", async () => {
    const s = await setup();
    const post = await discussion.createPost(s.a, { lectureId: s.lecture.id, text: "top", image: { buffer: PNG, name: "p.png" } });
    const reply = await discussion.createPost(s.b, { lectureId: s.lecture.id, parentId: post.id, text: "re", image: { buffer: PNG, name: "q.png" } });
    const files = await db.storedFile.findMany({ where: { id: { in: [post.imageFileId!, reply.imageFileId!] } } });
    expect(files).toHaveLength(2);
    await discussion.deletePost(s.a, post.id);
    expect(await db.post.findUnique({ where: { id: reply.id } })).toBeNull();
    expect(await db.storedFile.count({ where: { id: { in: files.map((f) => f.id) } } })).toBe(0);
    for (const file of files) expect(fs.existsSync(storedPath(file))).toBe(false);
  });
});

describe("unread", () => {
  test("unread counts posts by others since the user last opened the discussion", async () => {
    const s = await setup();
    await discussion.createPost(s.a, { lectureId: s.lecture.id, text: "mine" });
    expect(await discussion.unreadCounts(s.a, [s.lecture.id])).toEqual({ [s.lecture.id]: 0 });
    expect(await discussion.unreadCounts(s.b, [s.lecture.id])).toEqual({ [s.lecture.id]: 1 });
    await discussion.markDiscussionSeen(s.b, s.lecture.id);
    expect(await discussion.unreadCounts(s.b, [s.lecture.id])).toEqual({ [s.lecture.id]: 0 });
    await discussion.createPost(s.a, { lectureId: s.lecture.id, text: "again" });
    expect(await discussion.unreadCounts(s.b, [s.lecture.id])).toEqual({ [s.lecture.id]: 1 });
  });
});

describe("removing a lecture or course", () => {
  test("post images are removed with their lecture and with their course", async () => {
    const s = await setup();
    const post = await discussion.createPost(s.a, { lectureId: s.lecture.id, text: "pic", image: { buffer: PNG, name: "p.png" } });
    const file = await db.storedFile.findUniqueOrThrow({ where: { id: post.imageFileId! } });
    await content.deleteLecture(s.admin, s.lecture.id);
    expect(await db.storedFile.findUnique({ where: { id: file.id } })).toBeNull();
    expect(fs.existsSync(storedPath(file))).toBe(false);

    const lecture2 = await content.saveLecture(s.admin, { courseId: s.course.id, number: 2, title: "Two", published: true });
    const post2 = await discussion.createPost(s.a, { lectureId: lecture2.id, text: "pic", image: { buffer: PNG, name: "q.png" } });
    const file2 = await db.storedFile.findUniqueOrThrow({ where: { id: post2.imageFileId! } });
    await content.deleteCourse(s.admin, s.course.id);
    expect(await db.storedFile.findUnique({ where: { id: file2.id } })).toBeNull();
  });
});

describe("sharing a note", () => {
  test("posts the note's text and anchor; the note stays; someone else's note cannot be shared", async () => {
    const s = await setup();
    const video = await db.resource.create({ data: { lectureId: s.lecture.id, kind: "VIDEO", label: "Rec" } });
    const note = await db.note.create({ data: { userId: s.a.id, lectureId: s.lecture.id, resourceId: video.id, timeSec: 41, text: "Cut-off $f_c$" } });
    const post = await discussion.shareNote(s.a, note.id);
    expect(post).toMatchObject({ userId: s.a.id, lectureId: s.lecture.id, text: "Cut-off $f_c$", resourceId: video.id, timeSec: 41 });
    expect(await db.note.findUnique({ where: { id: note.id } })).not.toBeNull();
    await expect(discussion.shareNote(s.b, note.id)).rejects.toBeInstanceOf(content.NotFoundError);
  });
});
