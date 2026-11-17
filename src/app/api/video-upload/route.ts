import { errorResponse, json } from "@/lib/api";
import { identify } from "@/lib/requestUser";
import { CHUNK_SIZE, createUpload } from "@/lib/services/uploads";

export const dynamic = "force-dynamic";

/** Starts a resumable video upload: { lectureId, name, size } → { id, offset, chunkSize }. */
export async function POST(request: Request) {
  const user = await identify(request, { mutating: true });
  if (user instanceof Response) return user;
  try {
    const upload = await createUpload(user, await request.json());
    return json(201, { id: upload.id, offset: 0, chunkSize: CHUNK_SIZE });
  } catch (error) {
    return errorResponse(error);
  }
}
