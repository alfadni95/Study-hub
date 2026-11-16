import { Readable } from "node:stream";
import { errorResponse, json } from "@/lib/api";
import { sameOrigin, userFromRequest } from "@/lib/auth";
import { OffsetMismatchError, appendChunk, cancelUpload, uploadStatus } from "@/lib/services/uploads";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** How many bytes the server has: the client continues from here after a dropped connection. */
export async function GET(request: Request, { params }: Context) {
  const user = await userFromRequest(request);
  if (!user) return json(401, { error: "not logged in" });
  try {
    return json(200, await uploadStatus(user, (await params).id));
  } catch (error) {
    return errorResponse(error);
  }
}

/** Appends one chunk. The `Upload-Offset` header must equal the bytes already stored. */
export async function PATCH(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return json(403, { error: "bad origin" });
  const user = await userFromRequest(request);
  if (!user) return json(401, { error: "not logged in" });
  const offset = Number(request.headers.get("upload-offset"));
  if (!request.body || !Number.isInteger(offset) || offset < 0) return json(400, { error: "invalid request" });
  try {
    return json(200, await appendChunk(user, (await params).id, offset, Readable.fromWeb(request.body as never)));
  } catch (error) {
    if (error instanceof OffsetMismatchError) return json(409, { offset: error.offset });
    return errorResponse(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return json(403, { error: "bad origin" });
  const user = await userFromRequest(request);
  if (!user) return json(401, { error: "not logged in" });
  try {
    await cancelUpload(user, (await params).id);
    return json(200, { ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
