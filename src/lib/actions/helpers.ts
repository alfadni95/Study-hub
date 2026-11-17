import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { ForbiddenError } from "../auth";
import { ValidationError } from "../errors";
import { FileRejectedError, FileTooLargeError } from "../files";
import { RateLimitedError } from "../services/discussion";
import { NotFoundError } from "../services/content";
import { EmailTakenError, InviteInvalidError } from "../services/users";

/** What every form action returns. `error` is a key under "errors" in the message files. */
export type ActionState = { error?: string; ok?: boolean; data?: Record<string, string> };

/** Runs an action body and turns known failures into a message key instead of a crash. */
export async function run(body: () => Promise<ActionState | void>): Promise<ActionState> {
  try {
    return (await body()) ?? { ok: true };
  } catch (error) {
    unstable_rethrow(error); // redirects and not-found must pass through
    if (error instanceof ForbiddenError) return { error: "forbidden" };
    if (error instanceof ZodError) return { error: "invalid" };
    if (error instanceof NotFoundError) return { error: "notFound" };
    if (error instanceof InviteInvalidError) return { error: "inviteInvalid" };
    if (error instanceof EmailTakenError) return { error: "emailTaken" };
    if (error instanceof ValidationError) return { error: "invalid" };
    if (error instanceof RateLimitedError) return { error: "postRateLimited" };
    if (error instanceof FileTooLargeError) return { error: "imageTooLarge" };
    if (error instanceof FileRejectedError) return { error: "imageType" };
    console.error("action failed:", error instanceof Error ? error.message : "unknown error");
    return { error: "generic" };
  }
}

export const str = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
};
