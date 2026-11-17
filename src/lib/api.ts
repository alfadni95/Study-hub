import { ZodError } from "zod";
import { ForbiddenError } from "./auth";
import { ValidationError } from "./errors";
import { FileRejectedError, FileTooLargeError } from "./files";
import { NotFoundError } from "./services/content";
import { InsufficientStorageError } from "./services/uploads";

export const json = (status: number, body: object) => Response.json(body, { status });

/** Maps the errors services throw to HTTP answers for route handlers. */
export function errorResponse(error: unknown): Response {
  if (error instanceof ForbiddenError) return json(403, { error: "forbidden" });
  if (error instanceof NotFoundError) return json(404, { error: "not found" });
  if (error instanceof FileTooLargeError) return json(413, { error: "too large" });
  if (error instanceof InsufficientStorageError) return json(507, { error: "not enough disk space" });
  if (error instanceof FileRejectedError) return json(415, { error: "file type not accepted" });
  if (error instanceof ValidationError) return json(400, { error: error.message });
  if (error instanceof ZodError || error instanceof SyntaxError) return json(400, { error: "invalid request" });
  console.error("request failed:", error instanceof Error ? error.message : "unknown error");
  return json(500, { error: "server error" });
}

/**
 * Reads a request body piece by piece. A connection that drops simply ends the body early
 * (reading it through Node stream adapters instead raised an uncaught error inside the server).
 */
export async function* bodyChunks(body: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } catch {
    return; // aborted by the client: keep what arrived, the client will ask for the offset
  } finally {
    reader.cancel().catch(() => undefined);
  }
}

