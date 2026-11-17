import type { User } from "@/generated/prisma/client";
import { sameOrigin, userFromRequest } from "./auth";
import { userFromBearer } from "./services/tokens";

/**
 * Who is making this request to a route that both the website and the admin API use:
 * an API token (`Authorization: Bearer shk_…`) or a logged-in browser session.
 * Browser requests that change something must come from our own origin (CSRF).
 */
export async function identify(request: Request, options: { mutating: boolean }): Promise<User | Response> {
  // Only a Bearer header is an API token; a browser behind HTTP basic auth sends "Basic …" with every request.
  const header = request.headers.get("authorization");
  if (header && /^bearer\s/i.test(header)) return (await userFromBearer(header)) ?? Response.json({ error: "invalid API token" }, { status: 401 });
  if (options.mutating && !sameOrigin(request)) return Response.json({ error: "bad origin" }, { status: 403 });
  return (await userFromRequest(request)) ?? Response.json({ error: "not logged in" }, { status: 401 });
}
