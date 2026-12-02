"use server";

import { headers } from "next/headers";
import { requireUser } from "../auth";
import { hasPushSubscription, removePushSubscription, savePushSubscription } from "../services/push";
import { type ActionState, run } from "./helpers";

/** Remembers this device's push subscription (PushSubscription.toJSON()) for the signed-in user. */
export async function subscribePush(subscription: unknown): Promise<ActionState> {
  return run(async () => {
    const user = await requireUser();
    await savePushSubscription(user, subscription, (await headers()).get("user-agent"));
  });
}

export async function unsubscribePush(endpoint: string): Promise<void> {
  try {
    await removePushSubscription(await requireUser(), String(endpoint));
  } catch {
    // The browser already forgot it; a stale row is removed at the next send (410).
  }
}

/** Whether the server sends this user's notifications to this device. */
export async function pushState(endpoint: string): Promise<boolean> {
  try {
    return await hasPushSubscription(await requireUser(), String(endpoint));
  } catch {
    return false;
  }
}
