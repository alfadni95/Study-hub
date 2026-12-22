// End-to-end check of phone notifications (docs/superpowers/specs/2026-12-02-push-notifications-design.md)
// against a running, freshly seeded server:
//
//   BASE_URL=http://localhost:3000 ADMIN_EMAIL=… ADMIN_PASSWORD=… node tests/e2e/push.mjs [screenshot-dir]
//
// Headless Chromium cannot reach a real push service, so PushManager is replaced by a stub that
// hands out a fake https subscription. The service worker's own push handler is driven through
// the DevTools protocol. Real delivery is checked by hand on a phone.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const adminEmail = process.env.ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.ADMIN_PASSWORD ?? "admin-pass-123";
const shots = process.argv[2];
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: shots ? 2 : 1 };
if (shots) fs.mkdirSync(shots, { recursive: true });
const step = (text) => console.log(`✓ ${text}`);
const shot = async (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });

/** Asks the page until the answer is something. (waitForFunction takes an async function's promise for an answer and returns at once.) */
async function until(page, ask, what) {
  for (let i = 0; i < 100; i++) {
    const answer = await page.evaluate(ask);
    if (answer) return answer;
    await page.waitForTimeout(200);
  }
  throw new Error(`20 seconds passed without: ${what}`);
}

/** A PushManager that works without a push service: the subscription lives in localStorage. */
function fakePush() {
  const make = (id) => ({
    endpoint: `https://fcm.googleapis.com/fcm/send/e2e-${id}`,
    expirationTime: null,
    toJSON() {
      return { endpoint: this.endpoint, expirationTime: null, keys: { p256dh: "BE2E-p256dh-key", auth: "e2e-auth" } };
    },
    async unsubscribe() {
      localStorage.removeItem("e2e-push-sub");
      return true;
    },
  });
  if (!("PushManager" in window)) return;
  PushManager.prototype.getSubscription = async function () {
    const id = localStorage.getItem("e2e-push-sub");
    return id ? make(id) : null;
  };
  PushManager.prototype.subscribe = async function (options) {
    const key = new Uint8Array(options.applicationServerKey);
    localStorage.setItem("e2e-push-options", JSON.stringify({ userVisibleOnly: options.userVisibleOnly, keyBytes: key.length }));
    const id = localStorage.getItem("e2e-push-sub") ?? String(Math.random()).slice(2);
    localStorage.setItem("e2e-push-sub", id);
    return make(id);
  };
}

// The full Chromium in new headless mode: the headless shell always answers "denied" for notifications.
const browser = await chromium.launch({ channel: "chromium" });
const problems = [];
const watch = (page, who) => page.on("pageerror", (error) => problems.push(`${who}: ${error.message}`));
async function login(context, email, password) {
  const page = await context.newPage();
  await page.goto(`${base}/login`);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click("button.btn-primary");
  await page.waitForURL(`${base}/`);
  return page;
}
const card = (page, variant) => page.locator(`[data-push="${variant}"]`);
/** Just the card: the fixed bottom bar would cover it in a full-page shot. */
async function cardShot(page, variant, name) {
  if (!shots) return;
  await card(page, variant).evaluate((el) => el.scrollIntoView({ block: "center" }));
  await card(page, variant).screenshot({ path: path.join(shots, `${name}.png`) });
}
async function waitState(page, variant, state) {
  await page.waitForSelector(`[data-push="${variant}"][data-state="${state}"]`, { timeout: 15_000 });
}

// ---------- admin: an invite ----------
const adminContext = await browser.newContext(phone);
const admin = await login(adminContext, adminEmail, adminPassword);
watch(admin, "admin");
await admin.goto(`${base}/admin/invites`);
await admin.click("button.btn-primary");
await admin.waitForSelector("input[readonly]");
const invite = (await admin.inputValue("input[readonly]")).replace(/^https?:\/\/[^/]+/, base);

// ---------- the new service worker keeps saved lecture files ----------
const studentContext = await browser.newContext(phone);
await studentContext.grantPermissions(["notifications"], { origin: base });
await studentContext.addInitScript(fakePush);
const student = await studentContext.newPage();
watch(student, "student");
await student.goto(`${base}/icons/icon-192.png`); // same origin, no service worker yet
await student.evaluate(async () => {
  await (await caches.open("sh-saved-v1")).put("/__saved/kept/0", new Response("saved bytes"));
  await (await caches.open("sh-offline-old")).put("/offline", new Response("old page"));
});
await student.goto(invite);
await student.fill("#name", "Push Student");
await student.fill("#email", "push-student@example.com");
await student.fill("#password", "student-pass-1");
await student.click("button.btn-primary");
await student.waitForURL(`${base}/`);
await until(student, async () => (await navigator.serviceWorker.ready).active?.state === "activated", "an active worker");
const cacheNames = await student.evaluate(() => caches.keys());
assert.ok(cacheNames.includes("sh-saved-v1"), `saved files survive the worker update: ${cacheNames}`);
assert.ok(!cacheNames.includes("sh-offline-old"), `old caches are still cleaned: ${cacheNames}`);
step("activating the worker keeps saved files and removes old caches");

// ---------- Home invitation, Settings card ----------
await waitState(student, "home", "off");
assert.ok(await card(student, "home").locator('[data-action="push-enable"]').isVisible());
await shot(student, "01-home-invite");
step("Home invites the student to turn phone notifications on");

await student.goto(`${base}/settings`);
await waitState(student, "settings", "off");
await cardShot(student, "settings", "02-settings-off");
await card(student, "settings").locator('[data-action="push-enable"]').click();
await waitState(student, "settings", "on");
const options = JSON.parse(await student.evaluate(() => localStorage.getItem("e2e-push-options")));
assert.deepEqual(options, { userVisibleOnly: true, keyBytes: 65 }, "subscribes with the site's VAPID key");
await student.reload();
await waitState(student, "settings", "on");
await cardShot(student, "settings", "03-settings-on");
step("Turn on: the card says on, also after a reload (the server knows the device)");

await student.goto(`${base}/`);
await student.waitForLoadState("networkidle");
assert.equal(await card(student, "home").count(), 0, "no invitation once it is on");
step("Home hides the invitation once notifications are on");

// ---------- the worker shows a pushed notification ----------
const cdp = await studentContext.newCDPSession(student);
await cdp.send("ServiceWorker.enable");
const registrationId = await new Promise((resolve) => {
  cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
    const mine = registrations.find((r) => r.scopeURL.startsWith(base) && !r.isDeleted);
    if (mine) resolve(mine.registrationId);
  });
});
const pushed = { title: "منصة المذاكرة", body: "محاضرة جديدة: SUD · 1. Sampling", url: "/assignments", tag: "NEW_LECTURE:e2e" };
await cdp.send("ServiceWorker.deliverPushMessage", { origin: base, registrationId, data: JSON.stringify(pushed) });
const note = await until(
  student,
  async () => {
    const [first] = await (await navigator.serviceWorker.ready).getNotifications();
    return first && { title: first.title, body: first.body, tag: first.tag, url: first.data?.url, icon: first.icon };
  },
  "the pushed notification",
);
assert.equal(note.title, pushed.title);
assert.equal(note.body, pushed.body);
assert.equal(note.tag, pushed.tag);
assert.equal(note.url, "/assignments");
assert.match(note.icon, /\/icons\/icon-192\.png$/);
step("a push message becomes a phone notification with its link");

// ---------- turning it off; dismissing the invitation ----------
await student.goto(`${base}/settings`);
await waitState(student, "settings", "on");
await card(student, "settings").locator('[data-action="push-disable"]').click();
await waitState(student, "settings", "off");
await student.reload();
await waitState(student, "settings", "off");
step("Turn off: back to off, also after a reload");

await student.goto(`${base}/`);
await waitState(student, "home", "off");
await card(student, "home").locator('[data-action="push-dismiss"]').click();
await student.waitForSelector('[data-push="home"]', { state: "detached" });
await student.reload();
await student.waitForLoadState("networkidle");
assert.equal(await card(student, "home").count(), 0, "a dismissed invitation stays away");
step("Not now: the invitation does not come back");

// ---------- blocked and unsupported browsers ----------
const deniedContext = await browser.newContext(phone);
await deniedContext.addInitScript(() => Object.defineProperty(Notification, "permission", { get: () => "denied" }));
const denied = await login(deniedContext, "push-student@example.com", "student-pass-1");
watch(denied, "denied");
await denied.goto(`${base}/settings`);
await waitState(denied, "settings", "denied");
await cardShot(denied, "settings", "04-settings-denied");
step("notifications blocked in the browser: Settings explains how to allow them");

const oldContext = await browser.newContext(phone);
await oldContext.addInitScript(() => {
  delete window.PushManager;
});
const old = await login(oldContext, "push-student@example.com", "student-pass-1");
watch(old, "unsupported");
await old.waitForLoadState("networkidle");
assert.equal(await card(old, "home").count(), 0, "no invitation where push is impossible");
await old.goto(`${base}/settings`);
await waitState(old, "settings", "unsupported");
step("a browser without push: no invitation, a short note in Settings");

const iphone = await browser.newContext({
  ...phone,
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
});
await iphone.addInitScript(() => {
  delete window.PushManager;
});
const ios = await login(iphone, "push-student@example.com", "student-pass-1");
await ios.goto(`${base}/settings`);
await waitState(ios, "settings", "ios-install");
await cardShot(ios, "settings", "05-settings-iphone");
step("iPhone in Safari: explains Add to Home Screen");

// ---------- the worker never intercepts requests ----------
const sw = await (await fetch(`${base}/sw.js`)).text();
assert.ok(!/addEventListener\(\s*["']fetch["']/.test(sw), "sw.js must not have a fetch listener");
assert.ok(/addEventListener\(\s*["']push["']/.test(sw) && /addEventListener\(\s*["']notificationclick["']/.test(sw));
step("sw.js has push and notificationclick, and no fetch handler");

assert.deepEqual(problems, [], `page errors: ${problems.join("; ")}`);
await browser.close();
console.log("push e2e: all passed");
