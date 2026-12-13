// End-to-end check of the slide translation and explanation («ترجمة وشرح») in the lecture's PDF viewer
// (docs/superpowers/specs/2026-12-13-slide-notes-design.md) against a running, freshly seeded server:
//
//   BASE_URL=http://localhost:3000 ADMIN_EMAIL=… ADMIN_PASSWORD=… node tests/e2e/slidenotes.mjs [screenshot-dir]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const adminEmail = process.env.ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.ADMIN_PASSWORD ?? "admin-pass-123";
const root = path.resolve(import.meta.dirname, "../..");
const fixtures = path.join(import.meta.dirname, "fixtures");
const shots = process.argv[2];
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: shots ? 2 : 1 };
if (shots) fs.mkdirSync(shots, { recursive: true });
const step = (text) => console.log(`✓ ${text}`);
const work = fs.mkdtempSync(path.join(os.tmpdir(), "slidenotes-"));

let token = "";
function hub(...args) {
  const result = spawnSync(process.execPath, [path.join(root, "tools/hub"), ...args], { cwd: work, encoding: "utf8", env: { ...process.env, HUB_URL: base, HUB_API_TOKEN: token } });
  assert.equal(result.status, 0, `hub ${args.join(" ")} failed:\n${result.stderr}${result.stdout}`);
  return result.stdout;
}

const browser = await chromium.launch();
const problems = [];
const watch = (page, who) => {
  page.on("pageerror", (error) => problems.push(`${who}: ${error.message}`));
  page.on("dialog", (dialog) => {
    problems.push(`${who}: unexpected dialog "${dialog.message()}"`);
    return dialog.dismiss();
  });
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
/** Waits (up to 20 s): the viewer and the panel are client code and the PDF loads after the first paint. */
const waitFor = (page, selector) => page.locator(selector).first().waitFor({ state: "visible", timeout: 20_000 });
const panel = (page) => page.locator("[data-slide-notes]");
const pageBox = (page) => page.locator('input[type="number"]').first();
const onPage = async (page, n) => {
  await page.locator(`[data-slide-notes][data-page="${n}"]`).waitFor({ timeout: 15_000 });
  assert.equal(await pageBox(page).inputValue(), String(n), `the viewer shows page ${n}`);
};

// ---------- admin: a lecture with two documents; slide notes for the first one through tools/hub ----------
const adminContext = await browser.newContext(phone);
const admin = await login(adminContext, adminEmail, adminPassword);
watch(admin, "admin");
await admin.goto(`${base}/admin/tokens`);
await admin.fill("input[name=name]", "e2e slide notes");
await admin.click("form:has(input[name=name]) button[type=submit]");
await admin.waitForSelector("input[readonly]");
token = await admin.inputValue("input[readonly]");
hub("course", "create", "CST", "Control Systems");
const lecture = JSON.parse(hub("lecture", "create", "CST", "Stability", "--json"));
hub("upload", lecture.id, path.join(fixtures, "slides.pdf"));
fs.copyFileSync(path.join(fixtures, "slides.pdf"), path.join(work, "notes.pdf"));
hub("upload", lecture.id, path.join(work, "notes.pdf"));
const resourceId = hub("pdf", lecture.id, "-o", "slides.pdf").match(/\(resource (\S+)\)/)[1];
const NOTES = {
  resourceId,
  slides: [
    { page: 2, title: "الاستقرار الداخلي", translation: "النظام مستقر تقاربيًا إذا كان $\\text{Re}\\,\\lambda < 0$ <img src=x onerror=alert(1)>", explanation: "- كل الأنماط تتلاشى\n- مثال: $x^2$ من الشريحة" },
    { page: 1, title: "مقدمة المحاضرة", translation: "المحاضرة 6: الاستقرار", explanation: "شريحة العنوان." },
  ],
};
fs.writeFileSync(path.join(work, "slide-notes.json"), JSON.stringify(NOTES));
assert.match(hub("pack", "part", lecture.id, "slideNotes", "slide-notes.json", "--dry-run"), /valid/i);
hub("pack", "part", lecture.id, "slideNotes", "slide-notes.json");
const saved = path.join(work, "saved");
hub("pack", "get", lecture.id, "-o", saved);
assert.deepEqual(JSON.parse(fs.readFileSync(path.join(saved, "slide-notes.json"), "utf8")).slides.map((s) => s.page), [1, 2]);
step("tools/hub sent the slide notes for the document «hub pdf» named, and pack get saved them back in page order");

await admin.goto(`${base}/admin/invites`);
await admin.click("button.btn-primary");
await admin.waitForSelector("input[readonly]");
const invite = (await admin.inputValue("input[readonly]")).replace(/^https?:\/\/[^/]+/, base);

// ---------- student (site in Arabic) ----------
const studentContext = await browser.newContext(phone);
const student = await studentContext.newPage();
watch(student, "student");
await student.goto(invite);
await student.fill("#name", "Slides Student");
await student.fill("#email", "slides-student@example.com");
await student.fill("#password", "student-pass-1");
await student.click("button.btn-primary");
await student.waitForURL(`${base}/`);
await student.goto(`${base}/lectures/${lecture.id}`);

await waitFor(student, `[data-resource="${resourceId}"] [data-slide-notes-toggle]`);
assert.equal(await student.locator("[data-slide-notes-toggle]").count(), 1, "only the slides document has the button");
const toggle = student.locator("[data-slide-notes-toggle]");
assert.match(await toggle.innerText(), /ترجمة وشرح/);
assert.equal(await toggle.getAttribute("aria-expanded"), "false");
assert.equal(await panel(student).count(), 0, "the panel is closed at first");
await toggle.click();
await onPage(student, 1);
assert.equal(await toggle.getAttribute("aria-expanded"), "true");
assert.match(await panel(student).innerText(), /الشريحة 1 من 5[\s\S]*مقدمة المحاضرة[\s\S]*الترجمة[\s\S]*المحاضرة 6: الاستقرار[\s\S]*الشرح المبسط[\s\S]*شريحة العنوان/);
assert.equal(await panel(student).locator("[lang=ar][dir=rtl]").count() > 0, true, "the content is Arabic, right to left");
assert.ok(await student.locator("[data-slide-prev]").isDisabled(), "no previous slide on page 1");
step("«ترجمة وشرح» opens the panel under slide 1 with its title, translation and explanation");

await student.locator("[data-slide-next]").click();
await onPage(student, 2);
const text = await panel(student).innerText();
assert.match(text, /الاستقرار الداخلي/);
assert.match(text, /<img src=x onerror=alert\(1\)>/, "HTML in the text is shown as text");
assert.equal(await panel(student).locator("img").count(), 0, "…and never becomes an element");
assert.ok((await panel(student).locator(".katex").count()) >= 2, "the maths is typeset");
assert.equal(await panel(student).locator("li").count(), 2, "bullets become a list");
if (shots) {
  await student.locator(`[data-resource="${resourceId}"]`).screenshot({ path: path.join(shots, "1-slide-notes-ar.png") });
}
step("the panel's «التالية» turns the slide itself; HTML stays text and maths is typeset");

await student.locator(`[data-resource="${resourceId}"] button[aria-label="الصفحة التالية"]`).click(); // the viewer's own arrow
await onPage(student, 3);
assert.match(await panel(student).innerText(), /لا يوجد شرح لهذه الشريحة/);
await pageBox(student).fill("5");
await onPage(student, 5);
assert.ok(await student.locator("[data-slide-next]").isDisabled(), "no next slide on the last page");
await student.locator("[data-slide-prev]").click();
await onPage(student, 4);
step("turning the slide in the viewer moves the panel; a slide with no entry says so; the ends are disabled");

await student.reload();
await waitFor(student, "[data-slide-notes]");
assert.equal(await student.locator("[data-slide-notes-toggle]").getAttribute("aria-expanded"), "true", "the panel stays open after a reload");
await student.locator("[data-slide-notes-toggle]").click();
assert.equal(await panel(student).count(), 0, "the button closes it");
await student.locator("[data-slide-notes-toggle]").click();
await pageBox(student).fill("2");
await onPage(student, 2);
await student.waitForTimeout(2000); // the viewer saves the page a moment after it settles (the English visit reopens here)
step("the open panel is remembered on the device, and the button closes and reopens it");

await panel(student).locator("button:has-text('أبلغ عن خطأ')").click();
await panel(student).locator("textarea").fill("الترجمة غير دقيقة");
await panel(student).locator("form button[type=submit]").click();
await panel(student).locator("[role=status]").waitFor();
await admin.goto(`${base}/manage/reports`);
assert.match(await admin.locator("main").innerText(), /ترجمة وشرح الشريحة[\s\S]*الاستقرار الداخلي[\s\S]*الترجمة غير دقيقة/);
assert.match(hub("reports"), /SLIDE_NOTE 2/);
step("a report on slide 2 reaches the staff labelled «ترجمة وشرح الشريحة» with the slide's title");

// ---------- English site ----------
await student.goto(`${base}/settings`);
await student.click("button[value=en]");
await student.waitForSelector("html[dir=ltr]");
await student.goto(`${base}/lectures/${lecture.id}`);
await waitFor(student, "[data-slide-notes]");
assert.match(await student.locator("[data-slide-notes-toggle]").innerText(), /Translate & explain/);
assert.match(await panel(student).innerText(), /Slide 2 of 5[\s\S]*Translation[\s\S]*Simple explanation/);
if (shots) await student.locator(`[data-resource="${resourceId}"]`).screenshot({ path: path.join(shots, "2-slide-notes-en.png") });
step("in English the labels are English and the content stays Arabic");

// ---------- a browser where storage throws ----------
const lockedContext = await browser.newContext(phone);
await lockedContext.addInitScript(() => {
  Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });
});
await lockedContext.addCookies(await studentContext.cookies());
const locked = await lockedContext.newPage();
watch(locked, "locked");
await locked.goto(`${base}/lectures/${lecture.id}`);
await waitFor(locked, "[data-slide-notes-toggle]");
await locked.locator("[data-slide-notes-toggle]").click();
await locked.locator("[data-slide-notes]").waitFor({ timeout: 15_000 });
step("with storage blocked the button still opens the panel");

// ---------- a lecture without slide notes has no button ----------
const plain = JSON.parse(hub("lecture", "create", "CST", "No notes", "--json"));
hub("upload", plain.id, path.join(fixtures, "slides.pdf"));
await student.goto(`${base}/lectures/${plain.id}`);
await waitFor(student, 'input[type="number"]');
assert.equal(await student.locator("[data-slide-notes-toggle]").count(), 0);
step("a lecture without slide notes shows no button");

assert.deepEqual(problems, [], `page errors: ${problems.join("; ")}`);
await browser.close();
console.log("slide notes e2e: all passed");
