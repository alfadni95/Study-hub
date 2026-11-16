import { errorResponse, json } from "@/lib/api";
import { userFromRequest } from "@/lib/auth";
import { exportFileName, exportNotes } from "@/lib/services/notes";

export const dynamic = "force-dynamic";

/** GET /api/notes/export?lectureId=… or ?courseId=… → the user's own notes as a Markdown file. */
export async function GET(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return json(401, { error: "not logged in" });
  const query = new URL(request.url).searchParams;
  const lectureId = query.get("lectureId");
  const courseId = query.get("courseId");
  if (Boolean(lectureId) === Boolean(courseId)) return json(400, { error: "name either a lecture or a course" });
  const scope = lectureId ? { lectureId } : { courseId: courseId! };
  try {
    const markdown = await exportNotes(user, scope);
    return new Response(markdown, {
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(await exportFileName(scope))}`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
