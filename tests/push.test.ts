import { beforeEach, describe, expect, test, vi } from "vitest";

// Phone notifications (docs/superpowers/specs/2026-12-02-push-notifications-design.md).
// The push services (Google, Apple) are outside: `web-push` is replaced by a recorder.
const sent: { endpoint: string; payload: Record<string, string>; options: Record<string, unknown> }[] = [];
const failFor = new Map<string, number>();
vi.mock("web-push", () => {
  const api = {
    generateVAPIDKeys: vi.fn(() => ({ publicKey: "PUBLIC-KEY", privateKey: "PRIVATE-KEY" })),
    sendNotification: vi.fn(async (sub: { endpoint: string }, payload: string, options: Record<string, unknown>) => {
      const code = failFor.get(sub.endpoint);
      if (code) throw Object.assign(new Error(`push service said ${code}`), { statusCode: code });
      sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload), options });
      return { statusCode: 201 };
    }),
  };
  return { default: api, ...api };
});

import * as webpush from "web-push";
import { db } from "@/lib/db";
import * as content from "@/lib/services/content";
import { notifyReply, sweepDeadlines } from "@/lib/services/notifications";
import { housekeeping } from "@/lib/housekeeping";
import { hasPushSubscription, removePushSubscription, savePushSubscription, vapidPublicKey, whenPushesSent } from "@/lib/services/push";
import { makeCourse, makeUser } from "./helpers/factory";

let n = 0;
const sub = (name = `d${++n}`) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}-${Date.now()}`, keys: { p256dh: "BPkey", auth: "authkey" } });

beforeEach(() => {
  sent.length = 0;
  failFor.clear();
});

describe("keys and subscriptions", () => {
  test("VAPID keys are generated once and kept", async () => {
    expect(await vapidPublicKey()).toBe("PUBLIC-KEY");
    expect(await vapidPublicKey()).toBe("PUBLIC-KEY");
    expect(webpush.generateVAPIDKeys).toHaveBeenCalledTimes(1);
    expect(await db.appSetting.findUnique({ where: { key: "vapid" } })).not.toBeNull();
  });

  test("subscribing twice with the same endpoint keeps one row; another account takes it over", async () => {
    const a = await makeUser(), b = await makeUser();
    const s = sub();
    await savePushSubscription(a, s, "Android Chrome");
    await savePushSubscription(a, s, "Android Chrome");
    expect(await db.pushSubscription.count({ where: { endpoint: s.endpoint } })).toBe(1);
    await savePushSubscription(b, s);
    const row = await db.pushSubscription.findUniqueOrThrow({ where: { endpoint: s.endpoint } });
    expect(row.userId).toBe(b.id);
    expect(await hasPushSubscription(a, s.endpoint)).toBe(false);
    expect(await hasPushSubscription(b, s.endpoint)).toBe(true);
  });

  test("an endpoint that is not https is refused", async () => {
    const a = await makeUser();
    await expect(savePushSubscription(a, { endpoint: "http://evil.example/x", keys: { p256dh: "k", auth: "a" } })).rejects.toThrow();
    expect(await db.pushSubscription.count({ where: { userId: a.id } })).toBe(0);
  });

  test("only the browsers' push services are accepted as endpoints", async () => {
    const a = await makeUser();
    const keys = { p256dh: "k", auth: "a" };
    for (const endpoint of ["https://intranet.local/hook", "https://example.com/fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.example/x"]) {
      await expect(savePushSubscription(a, { endpoint, keys }), endpoint).rejects.toThrow();
    }
    for (const endpoint of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/QabC",
      "https://wns2-db5p.notify.windows.com/w/?token=abc",
    ]) {
      await savePushSubscription(a, { endpoint, keys });
    }
    expect(await db.pushSubscription.count({ where: { userId: a.id } })).toBe(4);
  });

  test("removing only touches my own subscription", async () => {
    const a = await makeUser(), b = await makeUser();
    const s = sub();
    await savePushSubscription(a, s);
    await removePushSubscription(b, s.endpoint);
    expect(await hasPushSubscription(a, s.endpoint)).toBe(true);
    await removePushSubscription(a, s.endpoint);
    expect(await hasPushSubscription(a, s.endpoint)).toBe(false);
  });
});

describe("sending", () => {
  async function courseWithStudents() {
    const admin = await makeUser("ADMIN");
    const course = await makeCourse();
    const ar = await makeUser(), en = await makeUser("STUDENT", { locale: "en" });
    const arPhone = sub("ar-phone"), arLaptop = sub("ar-laptop"), enPhone = sub("en-phone");
    await savePushSubscription(ar, arPhone);
    await savePushSubscription(ar, arLaptop);
    await savePushSubscription(en, enPhone);
    return { admin, course, ar, en, arPhone, arLaptop, enPhone };
  }

  test("a new lecture is pushed to every device of each follower, in their language, with the lecture URL", async () => {
    const s = await courseWithStudents();
    const lecture = await content.saveLecture(s.admin, { courseId: s.course.id, number: 3, title: "Sampling", published: true });
    await whenPushesSent();
    const to = (e: string) => sent.find((m) => m.endpoint === e);
    for (const e of [s.arPhone.endpoint, s.arLaptop.endpoint, s.enPhone.endpoint]) {
      expect(to(e), e).toBeDefined();
      expect(to(e)!.payload.url).toBe(`/lectures/${lecture.id}`);
      expect(to(e)!.payload.body).toContain("Sampling");
    }
    expect(to(s.arPhone.endpoint)!.payload.body).toMatch(/^محاضرة جديدة/);
    expect(to(s.enPhone.endpoint)!.payload.body).toMatch(/^New lecture/);
    expect(to(s.enPhone.endpoint)!.options.TTL).toBe(86400);
    expect(to(s.enPhone.endpoint)!.options.vapidDetails).toMatchObject({ publicKey: "PUBLIC-KEY", privateKey: "PRIVATE-KEY" });
    expect(String((to(s.enPhone.endpoint)!.options.vapidDetails as { subject: string }).subject)).not.toContain("@example.com");
    expect(sent.filter((m) => m.endpoint.includes("ar-")).length).toBe(2);
  });

  test("a reply is pushed to the post's author with the discussion URL", async () => {
    const admin = await makeUser("ADMIN");
    const course = await makeCourse();
    const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "L1", published: true });
    const author = await makeUser(), replier = await makeUser();
    const phone = sub("author");
    await savePushSubscription(author, phone);
    await whenPushesSent();
    sent.length = 0;
    const post = await db.post.create({ data: { lectureId: lecture.id, userId: author.id, text: "question" } });
    const reply = await db.post.create({ data: { lectureId: lecture.id, userId: replier.id, parentId: post.id, text: "answer" } });
    await notifyReply(reply.id);
    await whenPushesSent();
    expect(sent.map((m) => [m.endpoint, m.payload.url])).toEqual([[phone.endpoint, `/lectures/${lecture.id}#discussion`]]);
  });

  test("a 410 removes that device; the other device still receives it", async () => {
    const s = await courseWithStudents();
    failFor.set(s.arPhone.endpoint, 410);
    await content.saveLecture(s.admin, { courseId: s.course.id, number: 4, title: "Gone", published: true });
    await whenPushesSent();
    expect(await db.pushSubscription.findUnique({ where: { endpoint: s.arPhone.endpoint } })).toBeNull();
    expect(sent.some((m) => m.endpoint === s.arLaptop.endpoint)).toBe(true);
    expect((await db.pushSubscription.findUniqueOrThrow({ where: { endpoint: s.arLaptop.endpoint } })).lastSentAt).not.toBeNull();
  });

  test("a push service error does not break creating the notification", async () => {
    const s = await courseWithStudents();
    failFor.set(s.enPhone.endpoint, 500);
    const lecture = await content.saveLecture(s.admin, { courseId: s.course.id, number: 5, title: "Still fine", published: true });
    await whenPushesSent();
    expect(await db.notification.count({ where: { lectureId: lecture.id, userId: s.en.id } })).toBe(1);
    expect(await db.pushSubscription.findUnique({ where: { endpoint: s.enPhone.endpoint } })).not.toBeNull();
  });
});

describe("the hourly deadline sweep", () => {
  test("the hourly sweep reminds students who never open the site, once", async () => {
    const admin = await makeUser("ADMIN");
    const course = await makeCourse();
    const student = await makeUser(), finished = await makeUser();
    const phone = sub("sweep");
    await savePushSubscription(student, phone);
    const now = new Date();
    const a = await db.assignment.create({ data: { courseId: course.id, title: "HW sweep", dueAt: new Date(now.getTime() + 5 * 3_600_000), published: true } });
    await db.assignmentDone.create({ data: { userId: finished.id, assignmentId: a.id } });
    void admin;
    await sweepDeadlines(now);
    await whenPushesSent();
    expect(await db.notification.count({ where: { assignmentId: a.id, userId: student.id, kind: "DEADLINE" } })).toBe(1);
    expect(await db.notification.count({ where: { assignmentId: a.id, userId: finished.id } })).toBe(0);
    expect(sent.filter((m) => m.endpoint === phone.endpoint).map((m) => m.payload.url)).toEqual(["/assignments"]);
    await sweepDeadlines(new Date(now.getTime() + 3_600_000));
    await whenPushesSent();
    expect(await db.notification.count({ where: { assignmentId: a.id, userId: student.id } })).toBe(1);
    expect(sent.filter((m) => m.endpoint === phone.endpoint).length).toBe(1);
  });

  test("housekeeping runs the sweep", async () => {
    const course = await makeCourse();
    const student = await makeUser();
    const a = await db.assignment.create({ data: { courseId: course.id, title: "HW house", dueAt: new Date(Date.now() + 2 * 3_600_000), published: true } });
    await housekeeping(new Date());
    expect(await db.notification.count({ where: { assignmentId: a.id, userId: student.id } })).toBe(1);
  });
});
