"use server";

import { getLocale } from "next-intl/server";
import { requireUser } from "../auth";
import { formatDateTime } from "../dates";
import { NotFoundError } from "../services/content";
import * as discussion from "../services/discussion";
import { type ActionState, run, str } from "./helpers";

/** What the browser gets for one post: only what the discussion shows. */
export type PostDTO = {
  id: string;
  text: string;
  author: string;
  when: string;
  edited: boolean;
  imageUrl: string | null;
  isQuestion: boolean;
  acceptedReplyId: string | null;
  pinned: boolean;
  anchor: { resourceId: string; timeSec: number | null; page: number | null } | null;
  canEdit: boolean;
  canModerate: boolean;
  canAccept: boolean;
  replies: PostDTO[];
};

function toDTO(post: discussion.PostView, locale: string): PostDTO {
  return {
    id: post.id,
    text: post.text,
    author: post.author.name,
    when: formatDateTime(post.createdAt, locale),
    edited: post.editedAt !== null,
    imageUrl: post.imageFileId ? `/api/files/${post.imageFileId}` : null,
    isQuestion: post.isQuestion,
    acceptedReplyId: post.acceptedReplyId,
    pinned: post.pinned,
    anchor: post.resourceId ? { resourceId: post.resourceId, timeSec: post.timeSec, page: post.page } : null,
    canEdit: post.canEdit,
    canModerate: post.canModerate,
    canAccept: post.canAccept,
    replies: post.replies.map((reply) => toDTO(reply, locale)),
  };
}

/** The lecture's discussion for the current user (also used by the page and by polling). */
export async function listPostsDTO(lectureId: string): Promise<PostDTO[]> {
  const user = await requireUser();
  const locale = await getLocale();
  return (await discussion.listPosts(user, lectureId)).map((post) => toDTO(post, locale));
}

/** The posts as they are now; `seen` when the student has them on screen, which marks them read. */
export async function pollPosts(lectureId: string, seen: boolean): Promise<PostDTO[] | null> {
  try {
    const user = await requireUser();
    const seenAt = new Date(); // before reading: a post arriving meanwhile stays unread
    const posts = await listPostsDTO(lectureId);
    if (seen) await discussion.markDiscussionSeen(user, lectureId, seenAt);
    return posts;
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

export async function createPost(formData: FormData): Promise<ActionState> {
  return run(async () => {
    const image = formData.get("image");
    const file = image instanceof File && image.size > 0 ? { buffer: Buffer.from(await image.arrayBuffer()), name: image.name } : null;
    await discussion.createPost(await requireUser(), {
      lectureId: str(formData, "lectureId"),
      parentId: str(formData, "parentId") || null,
      text: str(formData, "text"),
      isQuestion: formData.get("isQuestion") === "on",
      image: file,
    });
  });
}

export async function updatePost(id: string, text: string): Promise<ActionState> {
  return run(async () => void (await discussion.updatePost(await requireUser(), id, text)));
}

export async function deletePost(id: string): Promise<ActionState> {
  return run(async () => discussion.deletePost(await requireUser(), id));
}

export async function pinPost(id: string, pinned: boolean): Promise<ActionState> {
  return run(async () => discussion.setPinned(await requireUser(), id, pinned));
}

export async function acceptReply(replyId: string): Promise<ActionState> {
  return run(async () => discussion.acceptReply(await requireUser(), replyId));
}

export async function shareNote(noteId: string): Promise<ActionState> {
  return run(async () => void (await discussion.shareNote(await requireUser(), noteId)));
}
