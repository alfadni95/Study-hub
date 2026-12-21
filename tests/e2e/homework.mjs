// End-to-end check of homework on the lecture page (docs/superpowers/specs/2026-12-05-lecture-homework-design.md)
// against a running, freshly seeded server:
//
//   BASE_URL=http://localhost:3000 ADMIN_EMAIL=… ADMIN_PASSWORD=… node tests/e2e/homework.mjs [screenshot-dir]
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const adminEmail = process.env.ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.ADMIN_PASSWORD ?? "admin-pass-123";
const fixtures = path.join(import.meta.dirname, "fixtures");
const shots = process.argv[2];
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: shots ? 2 : 1 };
if (shots) fs.mkdirSync(shots, { recursive: true });
const step = (text) => console.log(`✓ ${text}`);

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
/** Just the homework section: the fixed bottom bar would cover it in a full-page shot. */
async function sectionShot(page, name) {
  if (!shots) return;
  await page.locator("#homework").evaluate((el) => el.scrollIntoView({ block: "start" }));
  await page.locator("#homework").screenshot({ path: path.join(shots, `${name}.png`) });
}

// ---------- admin: a lecture and two homeworks related to it ----------
const adminContext = await browser.newContext(phone);
const admin = await login(adminContext, adminEmail, adminPassword);
watch(admin, "admin");
await admin.goto(`${base}/manage`);
await admin.fill("#code", "SIG");
await admin.fill("#title", "Signals and Systems");
await admin.click("button.btn-primary");
await admin.waitForURL(/\/manage\/courses\//);
const courseId = admin.url().split("/").pop();
await admin.fill("#lecture-title", "Convolution");
await admin.setInputFiles("#files", path.join(fixtures, "slides.pdf"));
await admin.click("form:has(#lecture-title) button.btn-primary");
await admin.waitForURL(/\/manage\/lectures\//, { timeout: 120_000 });
const lectureId = admin.url().split("/").pop();

async function addAssignment(title, hoursAhead, { published = true, files = [] } = {}) {
  await admin.goto(`${base}/manage/courses/${courseId}`);
  await admin.click("summary:has-text('واجب جديد')");
  const due = new Date(Date.now() + 3 * 3_600_000 + hoursAhead * 3_600_000).toISOString().slice(0, 16); // Riyadh wall clock
  await admin.fill("[id^=a-title]", title);
  await admin.fill("[id^=a-due]", due);
  await admin.fill("[id^=a-desc]", "Problems 2.1–2.4, pages 1–2. Show that $y = x * h$.");
  await admin.selectOption("[id^=a-lecture]", lectureId);
  if (!published) await admin.uncheck("form:has([id^=a-title]) input[name=published]");
  await admin.click("form:has([id^=a-title]) button.btn-primary");
  await admin.waitForURL(/\/manage\/assignments\//);
  if (files.length) {
    await admin.setInputFiles("input[type=file]", files.map((f) => path.join(fixtures, f)));
    await admin.waitForFunction((n) => document.querySelectorAll("section li a[href*='/api/files/']").length === n, files.length, { timeout: 60_000 });
  }
  return admin.url().split("/").pop();
}
const hw1 = await addAssignment("HW1 — Convolution", 47, { files: ["slides.pdf", "week1.pptx"] });
const draft = await addAssignment("HW draft", 100, { published: false });
step("admin related a published homework (PDF + PowerPoint) and a draft to the lecture");

await admin.goto(`${base}/admin/invites`);
await admin.click("button.btn-primary");
await admin.waitForSelector("input[readonly]");
const invite = (await admin.inputValue("input[readonly]")).replace(/^https?:\/\/[^/]+/, base);

// ---------- student ----------
const studentContext = await browser.newContext(phone);
const student = await studentContext.newPage();
watch(student, "student");
await student.goto(invite);
await student.fill("#name", "Homework Student");
await student.fill("#email", "homework-student@example.com");
await student.fill("#password", "student-pass-1");
await student.click("button.btn-primary");
await student.waitForURL(`${base}/`);

const requests = [];
student.on("request", (request) => {
  if (request.method() === "POST") requests.push(request.postData() ?? "");
});
await student.goto(`${base}/lectures/${lectureId}`);
assert.match(await student.locator('a[href="#homework"]').innerText(), /الواجب: .*(يوم|ساعة)/, "the time left is at the top of the lecture");
await student.click('a[href="#homework"]');
await student.waitForSelector("#homework");
const order = await student.evaluate(() => {
  const homework = document.querySelector("section#homework");
  const discussion = document.querySelector("section#discussion");
  return discussion ? Boolean(homework.compareDocumentPosition(discussion) & Node.DOCUMENT_POSITION_FOLLOWING) : true;
});
assert.ok(order, "the homework comes before the discussion");
const articles = student.locator("#homework article[data-assignment]");
assert.equal(await articles.count(), 1, "the draft is hidden from students");
const article = articles.first();
assert.equal(await article.getAttribute("data-assignment"), hw1);
assert.equal(await article.getAttribute("data-status"), "soon", "due in 47 hours is soon");
assert.match(await article.innerText(), /HW1 — Convolution/);
assert.ok((await article.locator(".katex").count()) > 0, "maths in the description is rendered");
step("student sees the time left at the top of the lecture, which opens the homework; the draft is hidden");

await article.locator("[data-resource] canvas").first().waitFor({ timeout: 60_000 });
assert.equal(await article.locator("[data-resource]").count(), 1, "only the PDF opens in the viewer");
assert.match(await article.locator("[data-resource]").innerText(), /صفحات الواجب/);
const pptx = article.locator('a[href$="download=1"]', { hasText: "week1" });
assert.equal(await pptx.count(), 1, "the PowerPoint is a download chip");
step("the problem pages open in the slide viewer; the PowerPoint is a download");

const resourceId = await article.locator("[data-resource]").getAttribute("data-resource");
await article.locator("button[aria-label='الصفحة التالية']").click();
await student.waitForFunction(() => document.querySelector("#homework input[type=number]").value === "2");
await student.waitForTimeout(1500); // the viewer saves a page 0.8 s after it settles
assert.ok(!requests.some((body) => body.includes(resourceId)), `paging homework saves no position: ${requests.join(" | ")}`);
step("paging through the homework pages does not save a reading position");

const dueLine = article.locator("[data-due]");
const dueText = await dueLine.innerText();
assert.match(dueText, /يوم|ساعة/, `time left in Arabic: ${dueText}`);
assert.match(dueText, / · .*\d{1,2}:\d{2}/, `the due date and time: ${dueText}`);
assert.doesNotMatch(dueText, /[٠-٩]/, "Latin digits");
await sectionShot(student, "1-homework-soon");
step(`the small line under it shows the time left and the due date (${dueText.trim()})`);

await article.locator("button[role=checkbox]").click();
await student.waitForFunction((id) => document.querySelector(`#homework article[data-assignment="${id}"]`)?.dataset.status === "done", hw1);
await student.reload();
await student.waitForSelector(`#homework article[data-assignment="${hw1}"][data-status=done]`);
assert.match(await student.locator("#homework [data-due]").innerText(), /^\s*تم/);
await sectionShot(student, "2-homework-done");
step("ticking it marks it done, also after a reload");

// ---------- admin sees the draft too ----------
await admin.goto(`${base}/lectures/${lectureId}#homework`);
await admin.waitForSelector("#homework");
assert.equal(await admin.locator("#homework article[data-assignment]").count(), 2, "staff see drafts");
assert.match(await admin.locator(`#homework article[data-assignment="${draft}"]`).innerText(), /مسودة/);
step("the admin also sees the draft, marked as a draft");

assert.deepEqual(problems, [], `page errors: ${problems.join("; ")}`);
await browser.close();
console.log("homework e2e: all passed");
