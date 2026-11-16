import fs from "node:fs";
import { Readable } from "node:stream";
import { userFromRequest } from "@/lib/auth";
import { backupPath } from "@/lib/backup";
import { isAdmin } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** Download one database backup. Admins only; the name must be one of the listed backups. */
export async function GET(request: Request, { params }: { params: Promise<{ name: string }> }) {
  const user = await userFromRequest(request);
  if (!user) return new Response(null, { status: 401 });
  const { name } = await params;
  const file = isAdmin(user) ? backupPath(name) : null;
  if (!file) return new Response(null, { status: 404 });
  const { size } = await fs.promises.stat(file);
  return new Response(Readable.toWeb(fs.createReadStream(file)) as ReadableStream, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(size),
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
