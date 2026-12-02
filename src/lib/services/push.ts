import { createTranslator } from "next-intl";
import { generateVAPIDKeys, sendNotification } from "web-push";
import { z } from "zod";
import type { User } from "@/generated/prisma/client";
import ar from "@/i18n/ar.json";
import en from "@/i18n/en.json";
import { formatDateTime } from "../dates";
import { db } from "../db";
import { env } from "../env";

// Phone notifications (Web Push; docs/superpowers/specs/2026-12-02-push-notifications-design.md).
// Every in-site notification is also sent, encrypted, through the browser's own push service to the
// owner's devices. Sending never throws into the caller: a phone that is gone is just forgotten.

type Actor = Pick<User, "id" | "role">;
type Keys = { publicKey: string; privateKey: string };
export type NotificationRow = { userId: string; kind: string; key: string; lectureId?: string; postId?: string; assignmentId?: string };

const MESSAGES = { ar, en } as const;
const DAY_SECONDS = 86_400;

let keys: Promise<Keys> | null = null;

/** The site's VAPID keys: generated on first use and kept in the database, so backups keep them. */
async function vapidKeys(): Promise<Keys> {
  keys ??= (async () => {
    const saved = await db.appSetting.findUnique({ where: { key: "vapid" } });
    if (saved) return JSON.parse(saved.value) as Keys;
    const fresh = generateVAPIDKeys();
    try {
      await db.appSetting.create({ data: { key: "vapid", value: JSON.stringify(fresh) } });
      return fresh;
    } catch {
      // created meanwhile by another start: use that one
      return JSON.parse((await db.appSetting.findUniqueOrThrow({ where: { key: "vapid" } })).value) as Keys;
    }
  })();
  return keys.catch((error) => {
    keys = null;
    throw error;
  });
}

export async function vapidPublicKey(): Promise<string> {
  return (await vapidKeys()).publicKey;
}

/** Push services ask who sends: the site's https address, never a person's email. */
const vapidSubject = () => (env.APP_URL.startsWith("https:") ? env.APP_URL : "mailto:push@study-hub.invalid");

/**
 * The browsers' push services (Chrome/Android, Firefox, Safari/iPhone, Edge). Only these are accepted, so a
 * signed-in account cannot make the server send requests to an address of its choosing.
 */
const PUSH_HOSTS = ["fcm.googleapis.com", "android.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"];

function isPushService(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && !url.port && PUSH_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

const subscriptionInput = z.object({
  endpoint: z.string().url().max(2000).refine(isPushService, "not a browser push service"),
  keys: z.object({ p256dh: z.string().min(1).max(300), auth: z.string().min(1).max(200) }),
});

/** Remembers this device for the user (the same browser signing in as someone else moves to them). */
export async function savePushSubscription(user: Actor, input: unknown, userAgent?: string | null): Promise<void> {
  const data = subscriptionInput.parse(input);
  const fields = { userId: user.id, p256dh: data.keys.p256dh, auth: data.keys.auth, userAgent: userAgent?.slice(0, 300) ?? null };
  await db.pushSubscription.upsert({ where: { endpoint: data.endpoint }, create: { endpoint: data.endpoint, ...fields }, update: fields });
}

export async function removePushSubscription(user: Actor, endpoint: string): Promise<void> {
  await db.pushSubscription.deleteMany({ where: { endpoint, userId: user.id } });
}

export async function hasPushSubscription(user: Actor, endpoint: string): Promise<boolean> {
  return (await db.pushSubscription.count({ where: { endpoint, userId: user.id } })) > 0;
}

/** Title, text, link and tag of one notification, in the user's language; null when its subject is gone. */
export async function pushPayload(row: NotificationRow, locale: string): Promise<{ title: string; body: string; url: string; tag: string } | null> {
  const lang = locale === "en" ? "en" : "ar";
  const t = createTranslator({ locale: lang, messages: MESSAGES[lang], namespace: "notifications" });
  const title = MESSAGES[lang].app.name;
  if (row.kind === "NEW_LECTURE" && row.lectureId) {
    const lecture = await db.lecture.findUnique({ where: { id: row.lectureId }, include: { course: { select: { code: true } } } });
    if (!lecture) return null;
    return { title, body: t("newLecture", { what: `${lecture.course.code} · ${lecture.number}. ${lecture.title}` }), url: `/lectures/${lecture.id}`, tag: row.key };
  }
  if (row.kind === "REPLY" && row.postId) {
    const reply = await db.post.findUnique({ where: { id: row.postId }, include: { user: { select: { name: true } }, lecture: { select: { id: true, title: true } } } });
    if (!reply) return null;
    return { title, body: t("reply", { name: reply.user.name, title: reply.lecture.title }), url: `/lectures/${reply.lecture.id}#discussion`, tag: row.key };
  }
  if (row.kind === "DEADLINE" && row.assignmentId) {
    const a = await db.assignment.findUnique({ where: { id: row.assignmentId }, include: { course: { select: { code: true } } } });
    if (!a) return null;
    return { title, body: t("deadline", { what: `${a.course.code} · ${a.title}`, due: formatDateTime(a.dueAt, lang) }), url: "/assignments", tag: row.key };
  }
  return null;
}

/** Sends new notifications to their owners' devices. Never throws. */
export async function pushNotifications(rows: NotificationRow[]): Promise<void> {
  if (rows.length === 0) return;
  try {
    const userIds = [...new Set(rows.map((r) => r.userId))];
    const devices = await db.pushSubscription.findMany({ where: { userId: { in: userIds } }, include: { user: { select: { locale: true, active: true } } } });
    if (devices.length === 0) return;
    const { publicKey, privateKey } = await vapidKeys();
    const vapidDetails = { subject: vapidSubject(), publicKey, privateKey };
    for (const row of rows) {
      const mine = devices.filter((d) => d.userId === row.userId && d.user.active);
      if (mine.length === 0) continue;
      const payload = await pushPayload(row, mine[0].user.locale);
      if (!payload) continue;
      await Promise.all(
        mine.map(async (device) => {
          try {
            await sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, JSON.stringify(payload), { TTL: DAY_SECONDS, vapidDetails });
            await db.pushSubscription.updateMany({ where: { id: device.id }, data: { lastSentAt: new Date() } });
          } catch (error) {
            const status = (error as { statusCode?: number }).statusCode;
            if (status === 404 || status === 410) await db.pushSubscription.deleteMany({ where: { id: device.id } });
            else console.warn("push failed", status ?? (error as Error).message);
          }
        }),
      );
    }
  } catch (error) {
    console.warn("push failed", (error as Error).message);
  }
}

const pending = new Set<Promise<void>>();

/** Sends in the background, so creating a notification never waits for push services. */
export function schedulePush(rows: NotificationRow[]): void {
  if (rows.length === 0) return;
  const job: Promise<void> = pushNotifications(rows).finally(() => pending.delete(job));
  pending.add(job);
}

/** Resolves once every push started so far has been sent (used by tests and housekeeping). */
export async function whenPushesSent(): Promise<void> {
  while (pending.size) await Promise.all([...pending]);
}
