// End-to-end check of saving lecture files on the device (docs/superpowers/specs/2026-11-30-offline-saving-design.md)
// against a running, freshly seeded server:
//
//   BASE_URL=http://localhost:3000 ADMIN_EMAIL=… ADMIN_PASSWORD=… node tests/e2e/offline.mjs [screenshot-dir]
//
// Needs ffmpeg (to make a test clip) and the Playwright that is installed on the machine.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const adminEmail = process.env.ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.ADMIN_PASSWORD ?? "admin-pass-123";
const shots = process.argv[2];
const fixtures = path.join(import.meta.dirname, "fixtures");
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: shots ? 2 : 1 };
if (shots) fs.mkdirSync(shots, { recursive: true });
const step = (text) => console.log(`✓ ${text}`);
const shot = async (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });
const PART = 2 * 1024 * 1024;

// A web-playable clip of noise: it compresses badly, so the watched copy spans many 2 MiB parts.
const work = fs.mkdtempSync(path.join(os.tmpdir(), "offline-"));
const clip = path.join(work, "Noise lecture.mp4");
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "nullsrc=s=640x360:r=25,geq=random(1)*255:128:128",
  "-f", "lavfi", "-i", "sine=frequency=440:duration=15", "-t", "15", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "30",
  "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", "-movflags", "+faststart", clip]);

const browser = await chromium.launch();
const problems = [];
const watch = (page, who) => {
  page.on("pageerror", (error) => problems.push(`${who}: ${error.message}`));
  page.on("dialog", (dialog) => dialog.accept());
};
async function login(context, email, password) {
  const page = await context.newPage();
  await page.goto(`${base}/login`);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click("button.btn-primary");
  await page.waitForURL(`${base}/`);
  return page;
}
async function join(context, inviteUrl, name, email) {
  const page = await context.newPage();
  await page.goto(inviteUrl);
  await page.fill("#name", name);
  await page.fill("#email", email);
  await page.fill("#password", "student-pass-1");
  await page.click("button.btn-primary");
  await page.waitForURL(`${base}/`);
  return page;
}

// ---------- admin: a lecture with slides; two invites ----------
const adminContext = await browser.newContext(phone);
const admin = await login(adminContext, adminEmail, adminPassword);
watch(admin, "admin");
await admin.goto(`${base}/manage`);
await admin.fill("#code", "SUD");
await admin.fill("#title", "Offline course");
await admin.click("button.btn-primary");
await admin.waitForURL(/\/manage\/courses\//);
await admin.fill("#lecture-title", "Saved lecture");
await admin.setInputFiles("#files", path.join(fixtures, "slides.pdf"));
await admin.click("form:has(#lecture-title) button.btn-primary");
await admin.waitForURL(/\/manage\/lectures\//, { timeout: 120_000 });
const lectureUrl = admin.url().replace("/manage/lectures/", "/lectures/");
const invites = [];
for (let i = 0; i < 2; i++) {
  await admin.goto(`${base}/admin/invites`);
  await admin.click("button.btn-primary");
  await admin.waitForSelector("input[readonly]");
  invites.push((await admin.inputValue("input[readonly]")).replace(/^https?:\/\/[^/]+/, base));
}
const studentContext = await browser.newContext(phone);
const student = await join(studentContext, invites[0], "Amna", `amna+${Date.now()}@example.com`);
watch(student, "student");

// ---------- the video: no save control while it is still being compressed ----------
await admin.goto(lectureUrl.replace("/lectures/", "/manage/lectures/"));
await admin.setInputFiles("#video-file", clip);
let sawOptimizing = false;
for (let i = 0; i < 120; i++) {
  await student.goto(lectureUrl);
  const optimizing = await student.locator("#watch video").count() > 0 && await student.locator("#watch [data-save-offline]").count() === 0
    && /\d+%/.test(await student.locator("#watch").innerText());
  if (optimizing) sawOptimizing = true;
  if (await student.locator("#watch [data-save-offline]").count()) break;
  await student.waitForTimeout(1000);
}
assert.ok(sawOptimizing, "while the video was being compressed the student saw it without a save control");
step("while a video is still being compressed there is no save control under it");

// ---------- saving the video, with the connection dropping halfway ----------
const control = student.locator("#watch [data-save-offline]");
const videoFileId = await control.getAttribute("data-save-offline");
const size = Number(await control.getAttribute("data-size"));
const parts = Math.ceil(size / PART);
assert.ok(parts >= 3, `the compressed clip spans ${parts} parts`);
assert.match(await control.innerText(), /MB/);
let served = 0;
await studentContext.route(`**/api/files/${videoFileId}`, async (route) => {
  if (!route.request().headers().range) return route.continue();
  served += 1;
  return served <= 2 ? route.continue() : route.abort("connectionreset");
});
await control.locator("[data-action=save]").click();
await student.waitForSelector("#watch [data-save-offline][data-state=waiting]", { timeout: 30_000 });
await shot(student, "1-waiting");
step("the connection dropped after 2 parts and the control says it will continue when the connection is back");

await studentContext.unroute(`**/api/files/${videoFileId}`);
await student.reload();
await student.waitForSelector("#watch [data-save-offline][data-state=paused]");
const ranges = [];
student.on("request", (req) => {
  if (req.url().endsWith(`/api/files/${videoFileId}`) && req.headers().range) ranges.push(req.headers().range);
});
await student.locator("#watch [data-save-offline] [data-action=continue]").click();
await student.waitForSelector("#watch [data-save-offline][data-state=saved]", { timeout: 60_000 });
assert.equal(ranges.length, parts - 2, `continuing asked only for the missing parts (${ranges.length} of ${parts})`);
assert.equal(ranges[0], `bytes=${2 * PART}-${3 * PART - 1}`);
step(`after a reload, Continue fetched only the ${parts - 2} missing parts of ${parts}`);

// ---------- saving the slides ----------
const slides = student.locator("#slides [data-save-offline]").first();
await slides.locator("[data-action=save]").click();
await student.waitForSelector("#slides [data-save-offline][data-state=saved]", { timeout: 30_000 });
step("the slides were saved too");

// ---------- with the files unreachable, both still work ----------
let blocked = 0;
await studentContext.route("**/api/files/**", (route) => {
  blocked += 1;
  return route.abort("internetdisconnected");
});
await student.reload();
await student.waitForSelector("#slides canvas", { timeout: 30_000 });
const video = student.locator("#watch video");
await video.evaluate((el) => el.play());
await student.waitForFunction(() => document.querySelector("#watch video").currentTime > 1, null, { timeout: 30_000 });
await video.evaluate((el) => { el.currentTime = 10; });
await student.waitForFunction(() => { const v = document.querySelector("#watch video"); return v.currentTime >= 10 && v.readyState >= 2; }, null, { timeout: 30_000 });
assert.match(await video.getAttribute("src"), /^blob:/);
const blockedFiles = blocked;
await shot(student, "2-offline-playing");
step(`with the files unreachable the saved video plays and seeks, and the saved slides open (${blockedFiles} blocked requests were for other files)`);
await studentContext.unroute("**/api/files/**");

// ---------- My downloads ----------
await student.goto(`${base}/settings`);
await student.click("a[href='/downloads']");
await student.waitForURL(`${base}/downloads`);
await student.waitForSelector("[data-download]");
assert.equal(await student.locator("[data-download]").count(), 2, "the video and the slides are listed");
assert.equal(await student.locator("[data-download][data-state=saved]").count(), 2);
assert.match(await student.locator("[data-storage]").innerText(), /MB|GB/);
assert.notEqual(await student.locator("[data-download] .tag").first().getAttribute("data-ch"), null, "each file shows its course in the course's colour");
await shot(student, "3-downloads");
const pdfRow = student.locator("[data-download]:not([data-download='" + videoFileId + "'])");
const pdfId = await pdfRow.getAttribute("data-download");
await pdfRow.locator("[data-action=delete]").click();
await student.waitForFunction(() => document.querySelectorAll("[data-download]").length === 1);
const left = await student.evaluate(async (id) => (await (await caches.open("sh-saved-v1")).keys()).filter((r) => new URL(r.url).pathname.startsWith(`/__saved/${id}/`)).length, pdfId);
assert.equal(left, 0, "deleting removed the slides' parts");
assert.ok(await student.locator(`[data-download='${videoFileId}'] a[href^='/lectures/']`).count() === 1, "the row links to its lecture");
step("My downloads lists the saved files with storage used; deleting one removes its parts");

// ---------- another account on the same browser ----------
await studentContext.clearCookies();
const other = await join(studentContext, invites[1], "Musa", `musa+${Date.now()}@example.com`);
watch(other, "second student");
await other.goto(`${base}/downloads`);
await other.waitForSelector("[data-others]");
assert.equal(await other.locator("[data-download]").count(), 0, "the other account sees none of the first one's files");
assert.match(await other.locator("[data-others]").innerText(), /MB/);
await other.goto(lectureUrl);
await other.waitForSelector(`#watch [data-save-offline='${videoFileId}'][data-state=idle]`);
await other.waitForFunction(() => document.querySelector("#watch video")?.getAttribute("src")?.startsWith("/api/files/"));
assert.ok(!(await other.locator("#watch video").getAttribute("src")).startsWith("blob:"), "the other account streams from the server");
step("a second account on the same browser does not get the first account's saved copy");

await browser.close();
assert.deepEqual(problems, [], "no JavaScript errors in the pages");
console.log("\nOffline saving end-to-end check passed.");
