"use server";

import { revalidatePath } from "next/cache";
import { ForbiddenError, requireUser } from "../auth";
import { createBackup } from "../backup";
import { env } from "../env";
import * as users from "../services/users";
import { type ActionState, run, str } from "./helpers";

export async function createInvite(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async () => {
    const actor = await requireUser();
    const { token } = await users.createInvite(actor, {
      role: str(formData, "role") as "STUDENT",
      expiresInDays: str(formData, "expiresInDays") as unknown as number,
      maxUses: str(formData, "maxUses") as unknown as number,
    });
    revalidatePath("/admin/invites");
    return { ok: true, data: { url: `${env.APP_URL.replace(/\/$/, "")}/invite/${token}` } };
  });
}

export async function deleteInvite(formData: FormData): Promise<void> {
  await users.deleteInvite(await requireUser(), str(formData, "id"));
  revalidatePath("/admin/invites");
}

export async function setUserActive(formData: FormData): Promise<void> {
  await users.setUserActive(await requireUser(), str(formData, "id"), str(formData, "active") === "true");
  revalidatePath("/admin/users");
}

export async function resetPassword(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async () => {
    const { tempPassword } = await users.resetPassword(await requireUser(), str(formData, "id"));
    return { ok: true, data: { tempPassword, id: str(formData, "id") } };
  });
}

export async function backupNow(): Promise<void> {
  const actor = await requireUser();
  if (actor.role !== "ADMIN") throw new ForbiddenError();
  await createBackup();
  revalidatePath("/admin/storage");
}
