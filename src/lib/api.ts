import { ZodError } from "zod";
import { ForbiddenError } from "./auth";
import { FileRejectedError, FileTooLargeError } from "./files";
import { NotFoundError } from "./services/content";

export const json = (status: number, body: object) => Response.json(body, { status });

/** Maps the errors services throw to HTTP answers for route handlers. */
export function errorResponse(error: unknown): Response {
  if (error instanceof ForbiddenError) return json(403, { error: "forbidden" });
  if (error instanceof NotFoundError) return json(404, { error: "not found" });
  if (error instanceof FileTooLargeError) return json(413, { error: "too large" });
  if (error instanceof FileRejectedError) return json(415, { error: "file type not accepted" });
  if (error instanceof ZodError || error instanceof SyntaxError) return json(400, { error: "invalid request" });
  console.error("request failed:", error instanceof Error ? error.message : "unknown error");
  return json(500, { error: "server error" });
}
