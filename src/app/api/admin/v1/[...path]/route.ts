import { json } from "@/lib/api";
import { adminApi } from "@/lib/adminApi";
import { userFromBearer } from "@/lib/services/tokens";

export const dynamic = "force-dynamic";

// Every request needs `Authorization: Bearer <API token>`; the token acts as the admin who created it.
// The routes are listed in src/lib/adminApi.ts.

type Context = { params: Promise<{ path: string[] }> };

async function entry(request: Request, context: Context): Promise<Response> {
  const user = await userFromBearer(request.headers.get("authorization"));
  if (!user) return json(401, { error: "A valid API token is required (Authorization: Bearer …)." });
  return adminApi(user, request.method, (await context.params).path, request);
}

export { entry as GET, entry as POST, entry as PUT, entry as PATCH, entry as DELETE };
