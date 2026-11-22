import { serveMcp } from "@/lib/mcp";

export const dynamic = "force-dynamic";

// The same MCP server for apps that cannot send an Authorization header (ChatGPT accepts only
// OAuth or no authentication): the API token is part of the address, <site>/api/mcp/k/<token>.
// That address is a password: whoever has it can manage the site. Revoke the token if it leaks.

type Context = { params: Promise<{ token: string }> };

async function entry(request: Request, context: Context): Promise<Response> {
  return serveMcp(request, (await context.params).token);
}

export { entry as GET, entry as POST, entry as DELETE };
