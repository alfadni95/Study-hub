import { bodyChunks, errorResponse, json } from "@/lib/api";
import { identify } from "@/lib/requestUser";
import { OffsetMismatchError, appendChunk, cancelUpload, uploadStatus } from "@/lib/services/uploads";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** How many bytes the server has: the client continues from here after a dropped connection. */
export async function GET(request: Request, { params }: Context) {
  const user = await identify(request, { mutating: false });
  if (user instanceof Response) return user;
  try {
    return json(200, await uploadStatus(user, (await params).id));
  } catch (error) {
    return errorResponse(error);
  }
}

/** Appends one chunk. The `Upload-Offset` header must equal the bytes already stored. */
export async function PATCH(request: Request, { params }: Context) {
  const user = await identify(request, { mutating: true });
  if (user instanceof Response) return user;
  const header = request.headers.get("upload-offset");
  const offset = Number(header);
  if (!request.body || !header || !/^\d+$/.test(header)) return json(400, { error: "invalid request" });
  try {
    return json(200, await appendChunk(user, (await params).id, offset, bodyChunks(request.body)));
  } catch (error) {
    if (error instanceof OffsetMismatchError) return json(409, { offset: error.offset });
    return errorResponse(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  const user = await identify(request, { mutating: true });
  if (user instanceof Response) return user;
  try {
    await cancelUpload(user, (await params).id);
    return json(200, { ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
