// End-to-end check of course files (docs/superpowers/specs/2026-11-22-course-files-design.md) against a
// running, freshly seeded server:
//
//   BASE_URL=http://localhost:3000 ADMIN_EMAIL=… ADMIN_PASSWORD=… node tests/e2e/course-files.mjs [screenshot-dir]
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
const ar = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../../src/i18n/ar.json"), "utf8"));
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: shots ? 2 : 1 };
if (shots) fs.mkdirSync(shots, { recursive: true });

const browser = await chromium.launch();
const problems = [];
const watch = (page, who) => {
  page.on("pageerror", (error) => problems.push(`${who}: ${error.message}`));
  page.on("dialog", (dialog) => dialog.accept());
};
const shot = async (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });
const noSideScroll = async (page, where) =>
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, `${where}: page scrolls sideways`);
const step = (text) => console.log(`✓ ${text}`);

// ---------- admin: a course with a book and a link in its course files ----------
const adminContext = await browser.newContext(phone);
const admin = await adminContext.newPage();
watch(admin, "admin");
await admin.goto(`${base}/login`);
await admin.fill("#email", adminEmail);
await admin.fill("#password", adminPassword);
await admin.click("button.btn-primary");
await admin.waitForURL(`${base}/`);

await admin.goto(`${base}/manage`);
await admin.fill("#code", "IMS");
await admin.fill("#title", "Instrumentation & Measurement Systems");
await admin.click("button.btn-primary");
await admin.waitForURL(/\/manage\/courses\//);
const courseId = admin.url().split("/").pop();

await admin.setInputFiles("#course-files input[type=file]", path.join(fixtures, "slides.pdf"));
await admin.waitForSelector("#course-files li[data-course-file]");
await admin.fill("#course-files input[name=label]", "NotebookLM — IMS");
await admin.fill("#course-files input[name=url]", "https://notebooklm.google.com/x");
await admin.click("#course-files form:has(input[name=url]) button[type=submit]");
await admin.waitForFunction(() => document.querySelectorAll("#course-files li[data-course-file]").length === 2);
await noSideScroll(admin, "manage course");
await shot(admin, "cf-1-manage");
step("staff uploaded a PDF and added a link in the course files section");

await admin.goto(`${base}/admin/invites`);
await admin.click("button.btn-primary");
await admin.waitForSelector("input[readonly]");
const inviteUrl = (await admin.inputValue("input[readonly]")).replace(/^https?:\/\/[^/]+/, base);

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

await student.goto(`${base}/courses/${courseId}`);
await student.waitForSelector("#files");
assert.equal(await student.locator("#files h2").innerText(), ar.course.files);
assert.equal(await student.locator("#files [data-resource]").count(), 1, "one document card");
assert.equal(await student.locator("#files a[href='https://notebooklm.google.com/x']").count(), 1, "the link is listed");
const main = await student.locator("main").innerText();
assert.ok(main.includes(ar.course.noLectures), "course files are not lectures");
assert.equal(await student.locator("[data-point]").count(), 0, "course files are not on the course's signal");
assert.ok(!main.includes(ar.course.progress.replace("{done}", "0").replace("{total}", "1")), "course files do not count in progress");
await noSideScroll(student, "course");
step("student sees the course files section; it is not a lecture and not in the progress count");

await student.click("#files [data-resource] button[aria-expanded]");
await student.waitForSelector("#files canvas", { timeout: 60_000 });
assert.equal(await student.locator("#files [data-add-note]").count(), 0, "no note button on course files");
await student.click(`#files button[aria-label='${ar.lecture.nextPage}']`);
await student.waitForFunction(() => document.querySelector("#files input[type=number]").value === "2");
await student.waitForTimeout(2000); // the viewer saves the page a moment after it settles
await shot(student, "cf-2-course-files");
await student.reload();
await student.click("#files [data-resource] button[aria-expanded]");
await student.waitForSelector("#files canvas", { timeout: 60_000 });
assert.equal(await student.inputValue("#files input[type=number]"), "2", "the page is remembered");
step("the book opens in the viewer, without a note button, and reopens at the page the student left");

// ---------- access ----------
const fileUrl = await student.getAttribute("#files a[href*='/api/files/']", "href");
const anon = await browser.newContext();
assert.equal((await anon.request.get(`${base}${fileUrl}`)).status(), 401, "course files need a login");
assert.equal((await studentContext.request.get(`${base}${fileUrl}`)).status(), 200);
const upload = await studentContext.request.post(`${base}/api/upload?courseId=${courseId}`, {
  headers: { origin: base },
  multipart: { file: { name: "x.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") } },
});
assert.equal(upload.status(), 403, "students cannot add course files");
step("course files need a login, and students cannot add them");

// ---------- staff remove the link ----------
await admin.goto(`${base}/manage/courses/${courseId}`);
await admin.click("#course-files li[data-course-file]:has-text('NotebookLM') button.text-danger");
await admin.waitForFunction(() => document.querySelectorAll("#course-files li[data-course-file]").length === 1);
await student.reload();
await student.waitForSelector("#files");
assert.equal(await student.locator("#files a[href='https://notebooklm.google.com/x']").count(), 0, "the deleted link is gone");
step("staff deleted the link and it left the student's page");

await browser.close();
assert.deepEqual(problems, [], "no JavaScript errors in the pages");
console.log("\nCourse files end-to-end check passed.");
