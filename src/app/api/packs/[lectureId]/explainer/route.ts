import { errorResponse } from "@/lib/api";
import { userFromRequest } from "@/lib/auth";
import { getExplainerHtml } from "@/lib/services/packs";

export const dynamic = "force-dynamic";

/** The lecture's detailed explanation (generated HTML), served exactly like the board: sandboxed and never cached. */
export async function GET(request: Request, { params }: { params: Promise<{ lectureId: string }> }) {
  const user = await userFromRequest(request);
  if (!user) return new Response(null, { status: 401 });
  try {
    return new Response(await getExplainerHtml(user, (await params).lectureId), {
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
