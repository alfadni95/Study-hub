import { z } from "zod";
import { errorResponse, json } from "@/lib/api";
import { sameOrigin, userFromRequest } from "@/lib/auth";
import { saveMediaProgress } from "@/lib/services/study";

export const dynamic = "force-dynamic";

const body = z.object({ resourceId: z.string().min(1), position: z.number(), duration: z.number() });

/** Saves a playback position. A plain endpoint (not a server action) so it can be sent while the page is closing. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return json(403, { error: "bad origin" });
  const user = await userFromRequest(request);
  if (!user) return json(401, { error: "not logged in" });
  try {
    const data = body.parse(await request.json());
    await saveMediaProgress(user, data.resourceId, data.position, data.duration);
    return new Response(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
