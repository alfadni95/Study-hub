import { errorResponse, json } from "@/lib/api";
import { sameOrigin, userFromRequest } from "@/lib/auth";
import { CHUNK_SIZE, createUpload } from "@/lib/services/uploads";

export const dynamic = "force-dynamic";

/** Starts a resumable video upload: { lectureId, name, size } → { id, offset, chunkSize }. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return json(403, { error: "bad origin" });
  const user = await userFromRequest(request);
  if (!user) return json(401, { error: "not logged in" });
  try {
    const upload = await createUpload(user, await request.json());
    return json(201, { id: upload.id, offset: 0, chunkSize: CHUNK_SIZE });
  } catch (error) {
    return errorResponse(error);
  }
}
