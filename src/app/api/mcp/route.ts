import { serveMcp } from "@/lib/mcp";

export const dynamic = "force-dynamic";

// The MCP server for assistant apps (Claude, Gemini…): connect with the address <site>/api/mcp
// and the header `Authorization: Bearer <API token>` (Admin → API tokens). See src/lib/mcp.ts.

async function entry(request: Request): Promise<Response> {
  const header = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "");
  return serveMcp(request, header?.[1] ?? null);
}

export { entry as GET, entry as POST, entry as DELETE };
