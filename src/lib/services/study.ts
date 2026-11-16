import { z } from "zod";
import type { User } from "@/generated/prisma/client";
import { db } from "../db";
import { NotFoundError, getLecture } from "./content";

type Actor = Pick<User, "id" | "role">;

/** Remembers the page a student last viewed in a document. */
export async function saveDocumentPage(user: Actor, resourceId: string, page: number): Promise<void> {
  const pageNumber = z.number().int().min(1).max(100_000).parse(page);
  const resource = await db.resource.findUnique({ where: { id: resourceId }, select: { lectureId: true } });
  if (!resource || !(await getLecture(resource.lectureId, user))) throw new NotFoundError();
  await db.documentPosition.upsert({
    where: { userId_resourceId: { userId: user.id, resourceId } },
    update: { page: pageNumber },
    create: { userId: user.id, resourceId, page: pageNumber },
  });
}
