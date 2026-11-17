import { Readable } from "node:stream";
import { z } from "zod";
import type { Post, User } from "@/generated/prisma/client";
import { ForbiddenError, rateLimit } from "../auth";
import { db } from "../db";
import { ValidationError } from "../errors";
import { POST_IMAGE_MAX_BYTES, POST_MAX_CHARS } from "../postLimits";
import { deleteStoredFiles, FileRejectedError, storeUpload, stripJpegMetadata } from "../files";
import { NotFoundError, canManage, getLecture } from "./content";
import { notifyReply } from "./notifications";
import { indexPost, removeFromIndex } from "../search";

// Discussion under every lecture (SPEC §5.4): posts with one level of replies, questions with an
// accepted answer, pins, one image per post. Everyone who can see the lecture can take part.

type Actor = Pick<User, "id" | "role">;

export class RateLimitedError extends Error {}

export { POST_IMAGE_MAX_BYTES, POST_MAX_CHARS };
const POSTS_PER_WINDOW = 20;
const POST_WINDOW_MS = 10 * 60_000;

const text = z.string().trim().min(1).max(POST_MAX_CHARS);
const postInput = z.object({
  lectureId: z.string().min(1),
  parentId: z.string().min(1).nullable().optional(),
  text,
  isQuestion: z.boolean().optional(),
  image: z.object({ buffer: z.instanceof(Buffer), name: z.string() }).nullable().optional(),
  anchor: z
    .object({ resourceId: z.string().min(1), timeSec: z.number().min(0).finite().nullable().optional(), page: z.number().int().min(1).nullable().optional() })
    .nullable()
    .optional(),
});

/** The lecture, if this user may see it (throws NotFoundError otherwise). */
async function visibleLecture(actor: Actor, lectureId: string) {
  const lecture = await getLecture(lectureId, actor);
  if (!lecture) throw new NotFoundError();
  return lecture;
}

export async function createPost(actor: Actor, input: z.input<typeof postInput>): Promise<Post> {
  const data = postInput.parse(input);
  const lecture = await visibleLecture(actor, data.lectureId);
  if (data.parentId) {
    const parent = await db.post.findUnique({ where: { id: data.parentId } });
    if (!parent || parent.lectureId !== lecture.id) throw new NotFoundError();
    if (parent.parentId) throw new ValidationError("Replies go under a top-level post.");
  }
  if (data.anchor && !lecture.resources.some((r) => r.id === data.anchor!.resourceId)) throw new ValidationError("The note belongs to another lecture.");
  if (!rateLimit(`post:${actor.id}`, POSTS_PER_WINDOW, POST_WINDOW_MS)) throw new RateLimitedError();

  let imageFileId: string | null = null;
  if (data.image) {
    const stored = await storeUpload(Readable.from([stripJpegMetadata(data.image.buffer)]), data.image.name, { maxBytes: POST_IMAGE_MAX_BYTES });
    if (stored.kind !== "image") {
      await deleteStoredFiles([stored.id]);
      throw new FileRejectedError();
    }
    imageFileId = stored.id;
  }
  const post = await db.post.create({
    data: {
      lectureId: lecture.id,
      userId: actor.id,
      parentId: data.parentId ?? null,
      text: data.text,
      isQuestion: data.parentId ? false : Boolean(data.isQuestion),
      imageFileId,
      resourceId: data.anchor?.resourceId ?? null,
      timeSec: data.anchor ? (data.anchor.timeSec ?? null) : null,
      page: data.anchor && data.anchor.timeSec == null ? (data.anchor.page ?? null) : null,
    },
  });
  await indexPost(post.id);
  if (post.parentId) await notifyReply(post.id);
  return post;
}

/** Posts a copy of one of the user's own notes, keeping its moment or page. The note stays private. */
export async function shareNote(actor: Actor, noteId: string): Promise<Post> {
  const note = await db.note.findUnique({ where: { id: noteId } });
  if (!note || note.userId !== actor.id) throw new NotFoundError();
  return createPost(actor, {
    lectureId: note.lectureId,
    text: note.text,
    anchor: note.resourceId ? { resourceId: note.resourceId, timeSec: note.timeSec, page: note.page } : null,
  });
}

/** A post in a lecture this user can see, plus whether they moderate that course. */
async function postFor(actor: Actor, id: string) {
  const post = await db.post.findUnique({ where: { id }, include: { lecture: { select: { courseId: true } } } });
  if (!post) throw new NotFoundError();
  await visibleLecture(actor, post.lectureId);
  return { post, staff: await canManage(actor, post.lecture.courseId) };
}

export async function updatePost(actor: Actor, id: string, newText: string): Promise<Post> {
  const { post } = await postFor(actor, id);
  if (post.userId !== actor.id) throw new ForbiddenError();
  const updated = await db.post.update({ where: { id }, data: { text: text.parse(newText), editedAt: new Date() } });
  await indexPost(id);
  return updated;
}

export async function deletePost(actor: Actor, id: string): Promise<void> {
  const { post, staff } = await postFor(actor, id);
  if (post.userId !== actor.id && !staff) throw new ForbiddenError();
  const replies = await db.post.findMany({ where: { parentId: id }, select: { id: true, imageFileId: true } });
  await db.post.delete({ where: { id } }); // replies go with it (cascade)
  for (const gone of [id, ...replies.map((r) => r.id)]) await removeFromIndex("post", gone);
  if (post.parentId) await db.post.updateMany({ where: { id: post.parentId, acceptedReplyId: id }, data: { acceptedReplyId: null } });
  await deleteStoredFiles([post.imageFileId, ...replies.map((r) => r.imageFileId)]);
}

export async function setPinned(actor: Actor, id: string, pinned: boolean): Promise<void> {
  const { post, staff } = await postFor(actor, id);
  if (!staff) throw new ForbiddenError();
  if (post.parentId) throw new ValidationError("Only top-level posts can be pinned.");
  await db.post.update({ where: { id }, data: { pinned } });
}

/** Marks a reply as the answer to its question; doing it again for the same reply clears it. */
export async function acceptReply(actor: Actor, replyId: string): Promise<void> {
  const { post: reply, staff } = await postFor(actor, replyId);
  if (!reply.parentId) throw new ValidationError("Only a reply can be the answer.");
  const question = await db.post.findUniqueOrThrow({ where: { id: reply.parentId } });
  if (!question.isQuestion) throw new ValidationError("This post is not a question.");
  if (question.userId !== actor.id && !staff) throw new ForbiddenError();
  await db.post.update({ where: { id: question.id }, data: { acceptedReplyId: question.acceptedReplyId === reply.id ? null : reply.id } });
}

const authorSelect = { select: { id: true, name: true } } as const;
type Row = Post & { user: { id: string; name: string } };
export type PostView = Post & { author: { id: string; name: string }; canEdit: boolean; canModerate: boolean; canAccept: boolean; replies: PostView[] };

/** Top-level posts (pinned first, then newest) with their replies (oldest first). */
export async function listPosts(actor: Actor, lectureId: string): Promise<PostView[]> {
  const lecture = await visibleLecture(actor, lectureId);
  const staff = lecture.canManage;
  const rows = await db.post.findMany({ where: { lectureId }, include: { user: authorSelect }, orderBy: { createdAt: "asc" } });
  const view = ({ user, ...row }: Row, canAccept: boolean): Omit<PostView, "replies"> => ({ ...row, author: user, canEdit: row.userId === actor.id, canModerate: staff, canAccept });
  const tops = rows.filter((r) => !r.parentId);
  return tops
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.getTime() - a.createdAt.getTime())
    .map((top) => {
      const canAccept = top.isQuestion && (top.userId === actor.id || staff);
      return { ...view(top, false), replies: rows.filter((r) => r.parentId === top.id).map((r) => ({ ...view(r, canAccept), replies: [] })) };
    });
}

export async function markDiscussionSeen(actor: Actor, lectureId: string, now = new Date()): Promise<void> {
  await db.discussionSeen.upsert({ where: { userId_lectureId: { userId: actor.id, lectureId } }, update: { seenAt: now }, create: { userId: actor.id, lectureId, seenAt: now } });
}

/** Posts by other people since this user last opened each lecture's discussion. */
export async function unreadCounts(actor: Actor, lectureIds: string[]): Promise<Record<string, number>> {
  const seen = await db.discussionSeen.findMany({ where: { userId: actor.id, lectureId: { in: lectureIds } } });
  const seenAt = new Map(seen.map((s) => [s.lectureId, s.seenAt]));
  const counts: Record<string, number> = {};
  for (const lectureId of lectureIds) {
    const since = seenAt.get(lectureId);
    counts[lectureId] = await db.post.count({ where: { lectureId, userId: { not: actor.id }, ...(since ? { createdAt: { gt: since } } : {}) } });
  }
  return counts;
}

