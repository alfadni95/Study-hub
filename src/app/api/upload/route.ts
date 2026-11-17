import { sameOrigin, userFromRequest } from "@/lib/auth";
import { handleFileUpload } from "@/lib/services/attach";

export const dynamic = "force-dynamic";

/**
 * POST /api/upload?lectureId=…      adds lecture material (PDF, PowerPoint, audio)
 * POST /api/upload?assignmentId=…   adds assignment attachments (PDF, PowerPoint, image)
 */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "bad origin" }, { status: 403 });
  const user = await userFromRequest(request);
  if (!user) return Response.json({ error: "not logged in" }, { status: 401 });
  const query = new URL(request.url).searchParams;
  return handleFileUpload(user, request, query.get("lectureId"), query.get("assignmentId"));
}
