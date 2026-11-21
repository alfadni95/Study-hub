// End-to-end check of the Phase 1 "done when" (SPEC §11) against a running, freshly seeded server.
//
//   BASE_URL=http://localhost:3000 ADMIN_EMAIL=… ADMIN_PASSWORD=… node tests/e2e/phase1.mjs [screenshot-dir]
//
// Uses the Playwright that is installed on the machine (not a project dependency).
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const adminEmail = process.env.ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.ADMIN_PASSWORD ?? "admin-pass-123";
const shots = process.argv[2];
const fixtures = path.join(import.meta.dirname, "fixtures");
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: shots ? 2 : 1 };
if (shots) fs.mkdirSync(shots, { recursive: true });

const browser = await chromium.launch();
const problems = [];
const watch = (page, who) => {
  page.on("pageerror", (error) => problems.push(`${who}: ${error.message}`));
  page.on("dialog", (dialog) => dialog.accept());
};
const shot = async (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });
const noSideScroll = async (page, where) =>
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, `${where}: page scrolls sideways`);
const step = (text) => console.log(`✓ ${text}`);

// ---------- anonymous ----------
const anon = await browser.newContext();
const anonPage = await anon.newPage();
await anonPage.goto(`${base}/`);
assert.match(anonPage.url(), /\/login$/, "anonymous visitors are sent to the login page");
assert.equal(await anonPage.getAttribute("html", "dir"), "rtl", "default language is Arabic (RTL)");
assert.equal((await anon.request.get(`${base}/api/health`)).status(), 200);
assert.match((await anon.request.get(`${base}/login`)).headers()["x-robots-tag"], /noindex/);
step("anonymous visitor is redirected to login; Arabic by default; noindex header present");

// ---------- admin ----------
const adminContext = await browser.newContext(phone);
const admin = await adminContext.newPage();
watch(admin, "admin");
await admin.goto(`${base}/login`);
await admin.fill("#email", adminEmail);
await admin.fill("#password", adminPassword);
await admin.click("button.btn-primary");
await admin.waitForURL(`${base}/`);
step("seeded admin can log in");

await admin.goto(`${base}/manage`);
await admin.fill("#code", "DSP");
await admin.fill("#title", "معالجة الإشارات الرقمية");
await admin.click("button.btn-primary");
await admin.waitForURL(/\/manage\/courses\//);
const courseId = admin.url().split("/").pop();

await admin.fill("#lecture-title", "Sampling and Aliasing");
await admin.setInputFiles("#files", ["week1.pptx", "slides.pdf", "lecture.mp3"].map((f) => path.join(fixtures, f)));
await admin.click("form:has(#lecture-title) button.btn-primary");
await admin.waitForURL(/\/manage\/lectures\//, { timeout: 120_000 });
const lectureId = admin.url().split("/").pop();
// wait for the PowerPoint → PDF conversion
await admin.waitForFunction(() => !document.querySelector("section li span.muted"), null, { timeout: 180_000 });
assert.equal(await admin.locator("section li span.text-danger").count(), 0, "no resource failed to convert");
step("admin created a course and a lecture with PowerPoint + PDF + audio in one form; conversion finished");

await admin.goto(`${base}/manage/courses/${courseId}`);
await admin.click("summary:has-text('واجب جديد')");
const due = new Date(Date.now() + 3 * 3_600_000 + 47 * 3_600_000).toISOString().slice(0, 16); // Riyadh wall clock, 47 hours ahead
await admin.fill("[id^=a-title]", "HW3 — Sampling");
await admin.fill("[id^=a-due]", due);
await admin.fill("[id^=a-desc]", "Solve problems 1–4. Show that $f_s \\ge 2 f_{max}$.");
await admin.click("form:has([id^=a-title]) button.btn-primary");
await admin.waitForURL(/\/manage\/assignments\//);
await admin.setInputFiles("input[type=file]", path.join(fixtures, "slides.pdf"));
await admin.waitForSelector("section li a[href*='/api/files/']");
step("admin created an assignment due in 47 hours with an attachment");

await admin.goto(`${base}/admin/invites`);
await admin.click("button.btn-primary");
await admin.waitForSelector("input[readonly]");
const inviteUrl = (await admin.inputValue("input[readonly]")).replace(/^https?:\/\/[^/]+/, base);
step("admin created an invite link");

// ---------- student on a phone ----------
const studentContext = await browser.newContext(phone);
const student = await studentContext.newPage();
watch(student, "student");
await student.goto(inviteUrl);
await student.fill("#name", "سارة");
await student.fill("#email", `sara+${Date.now()}@example.com`);
await student.fill("#password", "student-pass-1");
await student.click("button.btn-primary");
await student.waitForURL(`${base}/`);
step("student joined with the invite link");

const deadline = student.locator("li[data-status]").first();
await deadline.waitFor();
assert.equal(await deadline.getAttribute("data-status"), "soon", "a deadline 47 hours away is shown as 'soon'");
assert.match(await deadline.innerText(), /HW3/);
assert.match(await deadline.innerText(), /خلال|بعد/, "countdown text is shown in Arabic");
assert.doesNotMatch(await student.locator("main").innerText(), /[٠-٩]/, "Latin digits are used in Arabic");
await noSideScroll(student, "home (ar)");
await shot(student, "1-home-ar");
step("student sees the deadline countdown on Home (Arabic, RTL, Latin digits)");

// two taps from Home to the lecture: "new this week" → lecture
await student.click(`a[href='/lectures/${lectureId}']`);
await student.waitForSelector("#slides canvas", { timeout: 60_000 });
assert.equal(await student.locator("#slides .card").count(), 2, "both documents (converted PowerPoint and PDF) are listed");
await noSideScroll(student, "lecture");
// Turning a page must not hide the viewer (it used to vanish and make the page jump while the next page loaded).
await student.evaluate(() => {
  const viewer = document.querySelector("#slides [data-resource] div[dir=ltr]");
  window.__hidden = 0;
  window.__noCanvas = 0;
  const watch = () => {
    if (viewer.getBoundingClientRect().width === 0) window.__hidden++;
    if (!viewer.querySelector("canvas")) window.__noCanvas++;
  };
  new MutationObserver(watch).observe(viewer.closest("[data-resource]"), { subtree: true, childList: true, attributes: true });
});
await student.click("#slides button[aria-label='الصفحة التالية']");
await student.waitForFunction(() => document.querySelector("#slides input[type=number]").value === "2");
await student.waitForTimeout(1500);
assert.deepEqual(await student.evaluate(() => [window.__hidden, window.__noCanvas]), [0, 0], "the slide stays on screen while the next page loads");
await student.click("#listen button.btn-primary");
await student.waitForFunction(() => {
  const audio = document.querySelector("audio");
  return !audio.paused && audio.currentTime > 0;
}, null, { timeout: 30_000 });
await student.click("#listen button[aria-label='السرعة']");
assert.equal(await student.evaluate(() => document.querySelector("audio").playbackRate), 1.25);
assert.equal(await student.evaluate(() => document.querySelector("audio").preservesPitch), true);
await student.evaluate(() => window.scrollTo(0, 500));
await student.waitForTimeout(400);
const audioTop = await student.evaluate(() => document.querySelector("#listen").getBoundingClientRect().top);
assert.ok(audioTop > 0 && audioTop < 120, "the audio player stays on screen while scrolling the slides");
await shot(student, "2-lecture-slides-audio");
step("student sees the slides and plays the audio (sticky, speed 1.25×) on a phone-sized screen");

await student.waitForTimeout(1200); // let the page position save
await student.goto(`${base}/`);
await student.waitForSelector("a[href$='#slides']");
assert.match(await student.locator("a[href$='#slides']").innerText(), /2/, "Home offers to continue at page 2");
step("Home shows 'continue' at the page the student left");

// Phones often run a browser a few versions behind. The slides must still open there: pdf.js's
// default build calls the newest JavaScript functions without a fallback and used to leave "…" forever.
{
  const older = `delete Math.sumPrecise; delete Uint8Array.prototype.toHex; delete Uint8Array.prototype.toBase64;
    delete Uint8Array.fromBase64; delete Uint8Array.fromHex; delete Map.prototype.getOrInsert;
    delete Map.prototype.getOrInsertComputed; delete WeakMap.prototype.getOrInsert; delete WeakMap.prototype.getOrInsertComputed;`;
  const oldContext = await browser.newContext({ ...phone, storageState: await student.context().storageState() });
  await oldContext.addInitScript(older);
  await oldContext.route("**/pdfjs/pdf.worker*.mjs", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: older + (await response.text()) });
  });
  const oldPage = await oldContext.newPage();
  watch(oldPage, "older browser");
  // A slow phone connection: the box says the slides are loading instead of a bare "…".
  const cdp = await oldContext.newCDPSession(oldPage);
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 400, downloadThroughput: 50_000, uploadThroughput: 50_000 });
  await oldPage.goto(`${base}/lectures/${lectureId}`);
  const loading = oldPage.locator("#slides [data-loading-slides]").first();
  await loading.waitFor({ timeout: 60_000 });
  assert.match(await loading.innerText(), /جارٍ تحميل الشرائح/);
  await oldPage.waitForSelector("#slides canvas", { timeout: 90_000 });
  await oldContext.close();
}
step("the slides open in an older phone browser on a slow connection, with a loading message meanwhile");

await student.goto(`${base}/assignments`);
await student.waitForSelector("li[data-status=soon]");
assert.ok((await student.locator(".katex").count()) > 0, "maths in the description is rendered");
await student.click("li[data-status=soon] button[role=checkbox]");
await student.waitForSelector("a[aria-current=page]:has-text('(0)')");
await shot(student, "3-assignments-ar");
step("student ticks the assignment as done and it leaves 'upcoming'");

// English / LTR
await student.goto(`${base}/settings`);
await student.click("button[value=en]");
await student.waitForSelector("html[dir=ltr]");
await student.goto(`${base}/courses/${courseId}`);
await student.waitForSelector("h1");
await noSideScroll(student, "course (en)");
await shot(student, "4-course-en");
step("language switch to English flips the layout to LTR");

// ---------- access control ----------
const fileUrl = await admin.evaluate(async (id) => {
  const html = await (await fetch(`/lectures/${id}`)).text();
  return html.match(/\/api\/files\/[a-z0-9]+/)[0];
}, lectureId);
assert.equal((await anon.request.get(`${base}${fileUrl}`)).status(), 401, "files need a login");
const ranged = await studentContext.request.get(`${base}${fileUrl}`, { headers: { Range: "bytes=0-99" } });
assert.equal(ranged.status(), 206);
assert.equal((await ranged.body()).length, 100);
assert.equal((await student.goto(`${base}/admin`)).status(), 404, "students cannot open admin pages");
assert.equal((await student.goto(`${base}/manage`)).status(), 404, "students cannot open manage pages");
const upload = await studentContext.request.post(`${base}/api/upload?lectureId=${lectureId}`, {
  headers: { origin: base },
  multipart: { file: { name: "x.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") } },
});
assert.equal(upload.status(), 403, "students cannot upload");
step("files need a login, support Range, and students are kept out of admin/manage/upload");

await browser.close();
assert.deepEqual(problems, [], "no JavaScript errors in the pages");
console.log("\nPhase 1 end-to-end check passed.");
