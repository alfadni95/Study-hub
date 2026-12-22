// End-to-end check of the Phase 2 "done when" (SPEC §11) against a running, freshly seeded server:
// an upload that survives a dropped connection, compressed playback, resume position, note jump.
//
//   BASE_URL=http://localhost:3000 ADMIN_EMAIL=… ADMIN_PASSWORD=… node tests/e2e/phase2.mjs [screenshot-dir]
//
// Needs ffmpeg and the Playwright installed on the machine.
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
if (shots) fs.mkdirSync(shots, { recursive: true });
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: shots ? 2 : 1 };
const step = (text) => console.log(`✓ ${text}`);
const shot = async (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });

// A 90-second 1080p clip of about 20 MB in a format browsers cannot play (MPEG-4 in MKV):
// big enough for several 8 MB chunks, and it must be compressed before it can be watched.
const work = fs.mkdtempSync(path.join(os.tmpdir(), "phase2-"));
const clip = path.join(work, "Lecture 7 recording.mkv");
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=duration=90:size=1920x1080:rate=25",
  "-f", "lavfi", "-i", "sine=frequency=330:duration=90", "-c:v", "mpeg4", "-b:v", "1800k", "-c:a", "mp3", "-shortest", clip]);
const clipSize = fs.statSync(clip).size;
assert.ok(clipSize > 17_000_000, `test clip should span 3 chunks, got ${clipSize} bytes`);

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

// ---------- admin: upload with a dropped connection ----------
const adminContext = await browser.newContext(phone);
const admin = await login(adminContext, adminEmail, adminPassword);
watch(admin, "admin");
await admin.goto(`${base}/manage`);
await admin.fill("#code", "DSP");
await admin.fill("#title", "Digital Signal Processing");
await admin.click("button.btn-primary");
await admin.waitForURL(/\/manage\/courses\//);
const courseId = admin.url().split("/").pop();
await admin.fill("#lecture-title", "Filters");
await admin.fill("#number", "7");
await admin.click("form:has(#lecture-title) button.btn-primary");
await admin.waitForURL(/\/manage\/lectures\//);
const lectureId = admin.url().split("/").pop();

// The second chunk never reaches the server (the connection "drops"), once.
let chunks = 0;
let dropped = 0;
await admin.route("**/api/video-upload/*", async (route) => {
  if (route.request().method() !== "PATCH") return route.continue();
  chunks += 1;
  if (chunks === 2) {
    dropped += 1;
    return route.abort("connectionreset");
  }
  return route.continue();
});
await admin.setInputFiles("#video-file", clip);
await admin.waitForSelector("p.text-warn[role=status]", { timeout: 60_000 }); // "Connection lost. Trying again…"
await admin.waitForSelector("[data-processing], li:has-text('Lecture 7 recording')", { timeout: 120_000 });
assert.equal(dropped, 1);
assert.ok(chunks >= 4, `expected the dropped chunk to be sent again (saw ${chunks} chunk requests)`);
await admin.unroute("**/api/video-upload/*");
step(`a ${Math.round(clipSize / 1e6)} MB upload continued by itself after a dropped connection (${chunks} chunk requests, 1 dropped)`);

// an upload interrupted by closing the page is continued when the same file is chosen again
const second = path.join(work, "Second recording.mkv");
fs.copyFileSync(clip, second);
let sent = 0;
await admin.route("**/api/video-upload/*", async (route) => {
  if (route.request().method() !== "PATCH") return route.continue();
  sent += 1;
  return sent === 1 ? route.continue() : route.abort("connectionreset");
});
await admin.setInputFiles("#video-file", second);
await admin.waitForSelector("p.text-warn[role=status]", { timeout: 60_000 });
await admin.unroute("**/api/video-upload/*");
await admin.reload();
const offsets = [];
admin.on("request", (request) => {
  if (request.method() === "PATCH" && request.url().includes("/api/video-upload/")) offsets.push(Number(request.headers()["upload-offset"]));
});
await admin.setInputFiles("#video-file", second);
await admin.waitForSelector("li:has-text('Second recording')", { timeout: 120_000 });
assert.ok(offsets.length > 0 && offsets[0] >= 8 * 1024 * 1024, `after reopening the page the upload continued from ${offsets[0]}, not from 0`);
step(`after reloading the page, choosing the same file continued from ${Math.round(offsets[0] / 1e6)} MB instead of starting again`);

// wait for compression of both videos (one at a time)
await admin.waitForFunction(() => !document.querySelector("[data-processing]") && document.querySelectorAll("section li").length >= 2, null, { timeout: 600_000 });
assert.equal(await admin.locator("section li span.text-danger").count(), 0, "no video failed");
await admin.goto(`${base}/admin/invites`);
await admin.click("button.btn-primary");
await admin.waitForSelector("input[readonly]");
const inviteUrl = (await admin.inputValue("input[readonly]")).replace(/^https?:\/\/[^/]+/, base);
step("both videos were compressed in the background");

// ---------- student on a phone ----------
const studentEmail = `sara+${Date.now()}@example.com`;
const studentContext = await browser.newContext(phone);
const student = await studentContext.newPage();
watch(student, "student");
await student.goto(inviteUrl);
await student.fill("#name", "سارة");
await student.fill("#email", studentEmail);
await student.fill("#password", "student-pass-1");
await student.click("button.btn-primary");
await student.waitForURL(`${base}/`);
await student.goto(`${base}/lectures/${lectureId}`);
await student.waitForSelector("#watch video");
const video = student.locator("#watch video").first();
await video.evaluate((el) => new Promise((resolve) => (el.readyState >= 1 ? resolve() : el.addEventListener("loadedmetadata", resolve, { once: true }))));
const info = await video.evaluate((el) => ({ height: el.videoHeight, width: el.videoWidth, duration: Math.round(el.duration), poster: Boolean(el.poster) }));
assert.deepEqual(info, { height: 720, width: 1280, duration: 90, poster: true }, "the student gets the 720p compressed version with a poster");
const src = await video.evaluate((el) => el.src);
const head = await studentContext.request.get(src, { headers: { Range: "bytes=0-63" } });
assert.equal(head.status(), 206);
assert.equal(head.headers()["content-type"], "video/mp4");
assert.ok(Number(head.headers()["content-range"].split("/")[1]) < clipSize, "the compressed file is smaller than the upload");
assert.equal((await (await browser.newContext()).request.get(src)).status(), 401, "videos need a login");
step("the video plays compressed: MP4, 1280×720, smaller than the upload, with a poster, login required");

// play, move to 0:41, take a note there
await video.evaluate(async (el) => { el.muted = true; await el.play(); });
await student.waitForFunction(() => document.querySelector("#watch video").currentTime > 0.3);
await video.evaluate((el) => { el.currentTime = 41; });
await video.evaluate((el) => el.pause());
await student.locator("#watch [data-resource]").first().locator("button:has-text('أضف ملاحظة')").click();
await student.waitForSelector("#notes [data-anchor='0:41']");
await student.fill("#notes textarea", "Cut-off frequency: $f_c = \\frac{1}{2\\pi RC}$");
await student.click("#notes form button.btn-primary");
await student.waitForSelector("#notes [data-note]");
assert.ok((await student.locator("#notes [data-note] .katex").count()) > 0, "maths in the note is rendered");
await shot(student, "1-video-and-note");
step("student took a note at 0:41 while watching; maths is rendered");

// speed is remembered on the account
await student.click("[data-tab=lecture]");
await student.locator("#watch [data-resource]").first().locator("button[aria-label='السرعة']").click();
assert.equal(await video.evaluate((el) => el.playbackRate), 1.25);
await student.waitForTimeout(800);

// leave → Home offers to continue → come back at the same moment
await student.goto(`${base}/`);
const resume = student.locator("a[data-resume='VIDEO']");
await resume.waitFor();
assert.match(await resume.innerText(), /0:41/, "Home shows the moment the student left at");
await shot(student, "2-home-continue");
await student.goto(`${base}/courses/${courseId}`);
assert.equal(await student.locator("[data-watched]").first().getAttribute("data-watched"), "46", "the lecture card shows 41 s of 90 s watched");
await student.goto(`${base}/`);
await student.locator("a[data-resume='VIDEO']").click();
await student.waitForSelector("#watch [data-resumed='41']");
assert.ok(Math.abs((await video.evaluate((el) => el.currentTime)) - 41) < 1, "the video is back at 0:41");
assert.equal(await video.evaluate((el) => el.playbackRate), 1.25, "the chosen speed was remembered");
step("student who left at 0:41 came back to 0:41; Home and the lecture card show the progress; speed 1.25× remembered");

// tapping the note jumps to its moment
await video.evaluate((el) => { el.currentTime = 5; });
await student.click("[data-tab=talk]");
await student.click("#notes [data-note] button.chip");
await student.waitForFunction(() => Math.abs(document.querySelector("#watch video").currentTime - 41) < 1);
assert.ok(await video.isVisible(), "and brought the player back on screen");
step("tapping the note jumped the player back to 0:41");

// moving in the video while paused, then leaving through a link inside the site, keeps the new position
await video.evaluate((el) => { el.pause(); el.currentTime = 20; });
await student.waitForFunction(() => !document.querySelector("#watch video").seeking);
const saved = student.waitForResponse((r) => r.url().endsWith("/api/progress") && r.request().postData().includes('"position":20'));
await student.click("main a[aria-label='رجوع']");
await student.waitForURL(/\/courses\//);
assert.equal((await saved).status(), 204);
await student.reload(); // the course page may have been drawn a moment before the save arrived
assert.equal(await student.locator("[data-watched]").first().getAttribute("data-watched"), "22", "the lecture card shows 20 s of 90 s after leaving by a link");
await video.page().goto(`${base}/lectures/${lectureId}`);
await student.waitForSelector("#watch [data-resumed='20']");
await video.evaluate((el) => { el.currentTime = 41; el.pause(); });
await student.waitForFunction(() => !document.querySelector("#watch video").seeking);
await student.locator("#watch [data-resource]").first().locator("button[aria-label='+10 ثوانٍ'], button:has-text('+10')").first().click();
await video.evaluate((el) => { el.currentTime = 41; });
await student.goto(`${base}/`);
await student.goto(`${base}/lectures/${lectureId}`);
await student.waitForSelector("#watch [data-resumed='41']");
step("a position changed while paused is kept when leaving through a link inside the site");

// the same account on another device: position, speed and notes are there
const otherDevice = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const laptop = await login(otherDevice, studentEmail, "student-pass-1");
await laptop.goto(`${base}/lectures/${lectureId}`);
await laptop.waitForSelector("#watch [data-resumed='41']");
assert.equal(await laptop.locator("#watch video").first().evaluate((el) => el.playbackRate), 1.25);
assert.equal(await laptop.locator("#notes [data-note]").count(), 1);
step("on a second device the same student has the position, the speed and the note");

// export, and privacy
const exported = await (await studentContext.request.get(`${base}/api/notes/export?lectureId=${lectureId}`)).text();
assert.match(exported, /## 7\. Filters/);
assert.match(exported, /\*\*\[0:41\] Lecture 7 recording\*\* — Cut-off frequency/);
const adminView = await (await adminContext.request.get(`${base}/api/notes/export?lectureId=${lectureId}`)).text();
assert.doesNotMatch(adminView, /Cut-off/, "another user (even the admin) does not get the student's notes");
step("notes export as Markdown with their timestamps, and stay private");

// ---------- admin: jobs, storage, backups ----------
await admin.goto(`${base}/admin/jobs`);
assert.equal(await admin.locator("main li .badge.text-ok").count(), 2, "both compression jobs are listed as done");
await admin.goto(`${base}/admin/storage`);
await admin.waitForSelector("dl");
assert.match(await admin.locator("dl").innerText(), /MB/, "space used by videos is shown");
await admin.click("button[data-backup-now]");
await admin.waitForSelector("a[href^='/api/admin/backups/db-']");
const backupHref = await admin.locator("a[href^='/api/admin/backups/db-']").first().getAttribute("href");
const backup = await adminContext.request.get(`${base}${backupHref}`);
assert.equal(backup.status(), 200);
assert.equal((await backup.body()).subarray(0, 15).toString(), "SQLite format 3");
assert.equal((await studentContext.request.get(`${base}${backupHref}`)).status(), 404, "students cannot download backups");
assert.equal((await student.goto(`${base}/admin/storage`)).status(), 404);
await shot(admin, "3-storage");
step("admin sees the jobs and storage panel, makes a backup and downloads it; students cannot");

// ---------- a recording in two parts becomes one video ----------
await admin.goto(`${base}/manage/lectures/${lectureId}`);
assert.equal((await student.goto(`${base}/lectures/${lectureId}`)).status(), 200);
assert.equal(await student.locator("#watch video").count(), 2, "before: two separate players");
await admin.locator("form:has([data-merge]) button[type=submit]").click();
// wait until the lecture has one video and nothing is being processed (or the merge failed)
for (let i = 0; i < 100; i++) {
  await admin.waitForTimeout(3000);
  await admin.reload();
  if ((await admin.locator("[data-merge-error]").count()) > 0) break;
  if ((await admin.locator("[data-managed-resource]").count()) === 1 && (await admin.locator("[data-processing]").count()) === 0) break;
}
assert.equal(await admin.locator("[data-merge-error]").count(), 0, "the merge did not fail");
await student.goto(`${base}/lectures/${lectureId}`);
assert.equal(await student.locator("#watch video").count(), 1, "after: one player");
const merged = student.locator("#watch video").first();
await merged.evaluate((el) => new Promise((resolve) => (el.readyState >= 1 ? resolve() : el.addEventListener("loadedmetadata", resolve, { once: true }))));
assert.equal(Math.round(await merged.evaluate((el) => el.duration)), 180, "one video of 3 minutes (two 90-second parts)");
await merged.evaluate((el) => { el.currentTime = 150; });
await student.waitForFunction(() => Math.abs(document.querySelector("#watch video").currentTime - 150) < 1);
assert.equal(await student.locator("#notes [data-note]").count(), 1, "the note taken on the first part is still there");
await admin.goto(`${base}/admin/jobs`);
assert.match(await admin.locator("main").innerText(), /دمج أجزاء الفيديو|Merge video parts/, "the merge is listed among the jobs");
step("a lecture recorded in two parts was merged with one button: students see one 3-minute video and can seek into the second part");

await browser.close();
fs.rmSync(work, { recursive: true, force: true });
assert.deepEqual(problems, [], "no JavaScript errors in the pages");
console.log("\nPhase 2 end-to-end check passed.");
