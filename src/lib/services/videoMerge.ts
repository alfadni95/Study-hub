import type { Job, User } from "@/generated/prisma/client";
import { db } from "../db";
import { ValidationError } from "../errors";
import { enqueue } from "../jobs";
import { assertCanManage, NotFoundError } from "./content";

type Actor = Pick<User, "id" | "role">;

/**
 * Joins a lecture's videos into one, in the order shown on the lecture (a recording that came in
 * parts). The first part keeps its place and receives the joined file; students keep watching it
 * while the job runs. The work itself is `mergeVideoParts` in src/lib/videoMerge.ts.
 */
export async function startVideoMerge(actor: Actor, lectureId: string): Promise<Job> {
  const lecture = await db.lecture.findUnique({ where: { id: lectureId } });
  if (!lecture) throw new NotFoundError();
  await assertCanManage(actor, lecture.courseId);
  const videos = await db.resource.findMany({ where: { lectureId, kind: "VIDEO" }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  if (videos.length < 2) throw new ValidationError("A merge needs at least two videos.");
  if (videos.some((video) => video.status !== "READY" || !video.videoFileId)) throw new ValidationError("Wait until every video is ready.");
  const [first, ...rest] = videos;
  await db.resource.update({ where: { id: first.id }, data: { status: "PROCESSING", progress: 0, error: null } });
  return enqueue("merge-videos", { resourceId: first.id, partIds: rest.map((video) => video.id).join(",") });
}
