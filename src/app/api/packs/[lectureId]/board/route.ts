import { errorResponse } from "@/lib/api";
import { userFromRequest } from "@/lib/auth";
import { getBoardHtml } from "@/lib/services/packs";

export const dynamic = "force-dynamic";

/**
 * The lecture's interactive board (generated HTML). The page loads it as text and puts it in a
 * sandboxed iframe; the headers make sure it is sandboxed even if someone opens this address directly.
 */
export async function GET(request: Request, { params }: { params: Promise<{ lectureId: string }> }) {
  const user = await userFromRequest(request);
  if (!user) return new Response(null, { status: 401 });
  try {
    return new Response(await getBoardHtml(user, (await params).lectureId), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": "sandbox allow-scripts allow-popups",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
