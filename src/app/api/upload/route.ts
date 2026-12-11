import { sameOrigin, userFromRequest } from "@/lib/auth";
import { handleFileUpload, uploadTarget } from "@/lib/services/attach";

export const dynamic = "force-dynamic";

/**
 * POST /api/upload?lectureId=…      adds lecture material (PDF, PowerPoint, audio)
 * POST /api/upload?assignmentId=…   adds assignment attachments (PDF, PowerPoint, image)
 * POST /api/upload?courseId=…       adds course files (PDF, PowerPoint)
 * POST /api/upload?infographicFor=… sets a lecture's infographic (one image, replaces the current one)
 */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "bad origin" }, { status: 403 });
  const user = await userFromRequest(request);
  if (!user) return Response.json({ error: "not logged in" }, { status: 401 });
  return handleFileUpload(user, request, uploadTarget(new URL(request.url).searchParams));
}
