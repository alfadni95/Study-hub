import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { json } from "@/lib/api";
import { env } from "@/lib/env";
import { createMcpServer } from "@/lib/mcp";
import { userFromBearer } from "@/lib/services/tokens";

export const dynamic = "force-dynamic";

// The MCP server for assistant apps (Claude, ChatGPT, Gemini…). Connect it with the address
// <site>/api/mcp and the header `Authorization: Bearer <API token>` (Admin → API tokens).
// Stateless: every request gets a fresh server, so nothing is kept between requests.

async function entry(request: Request): Promise<Response> {
  const user = await userFromBearer(request.headers.get("authorization"));
  if (!user) return json(401, { error: "A valid API token is required (Authorization: Bearer …)." });
  const server = createMcpServer(user, env.APP_URL.replace(/\/$/, ""));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    void server.close();
  }
}

export { entry as GET, entry as POST, entry as DELETE };
