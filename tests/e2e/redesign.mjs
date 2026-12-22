// End-to-end check of the look and navigation against a running, freshly seeded server: the side rail
// and the tab bar, Home, the course page's signal, full lecture titles, and the assignment groups.
//
//   BASE_URL=http://localhost:3000 ADMIN_EMAIL=… ADMIN_PASSWORD=… node tests/e2e/redesign.mjs [screenshot-dir]
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const { chromium, devices } = createRequire(import.meta.url)("playwright");
const base = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const adminEmail = process.env.ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.ADMIN_PASSWORD ?? "admin-pass-123";
const root = path.resolve(import.meta.dirname, "../..");
const shots = process.argv[2];
if (shots) fs.mkdirSync(shots, { recursive: true });
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 1 };
const laptop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
const step = (text) => console.log(`✓ ${text}`);

const browser = await chromium.launch();
const problems = [];
const watch = (page, who) => {
  page.on("pageerror", (error) => problems.push(`${who}: ${error.message}`));
  page.on("console", (message) => message.type() === "error" && /hydrat|did not match/i.test(message.text()) && problems.push(`${who}: ${message.text()}`));
};
const shot = async (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });
const noSideScroll = async (page, where) =>
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, `${where}: page scrolls sideways`);
/** Text that is wider than its box, i.e. cut with "…". */
const cut = (page, selector) => page.locator(selector).evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent));

// ---------- admin: two courses, lectures with long English titles, deadlines ----------
const adminContext = await browser.newContext(phone);
const admin = await adminContext.newPage();
watch(admin, "admin");
await admin.goto(`${base}/login`);
await admin.fill("#email", adminEmail);
await admin.fill("#password", adminPassword);
await admin.click("button.btn-primary");
await admin.waitForURL(`${base}/`);
await admin.goto(`${base}/admin/tokens`);
await admin.fill("input[name=name]", "e2e redesign");
await admin.click("form:has(input[name=name]) button[type=submit]");
await admin.waitForSelector("input[readonly]");
const token = await admin.inputValue("input[readonly]");
const run = promisify(execFile);
const hub = async (...args) => (await run(process.execPath, [path.join(root, "tools/hub"), ...args], { env: { ...process.env, HUB_URL: base, HUB_API_TOKEN: token } })).stdout;
await hub("course", "create", "CST1", "Control System Theory");
await hub("course", "create", "IMS", "Instrumentation & Measurement Systems");
const TITLES = [
  "Lecture 1 : Introduction to Classical and Modern Control",
  "Lecture 2 : Modelling and State Space Description of Dynamic Systems",
  "Lecture 3: Realization of Transfer Functions by State Space Models",
  "استقرار الأنظمة الخطية ومعادلة ليابونوف وتطبيقاتها على الأنظمة غير الخطية",
];
const lectures = [];
for (const [i, title] of TITLES.entries()) lectures.push(JSON.parse(await hub("lecture", "create", "CST1", title, "--number", String(i + 1), "--json")).id);
await hub("lecture", "create", "CST1", "Lecture 5: Hidden draft", "--number", "5", "--draft");
for (let n = 1; n <= 12; n++) await hub("lecture", "create", "IMS", `Lecture ${n}: Sensing Elements ${n}`, "--number", String(n));

const riyadh = (ms) => new Date(Date.now() + 3 * 3_600_000 + ms).toISOString().slice(0, 16);
const DAY = 86_400_000;
const tomorrow = riyadh(DAY).slice(0, 10);
await hub("assignment", "create", "CST1", "Due tomorrow", `${tomorrow}T23:59`);
await hub("assignment", "create", "IMS", "Due in two weeks", riyadh(14 * DAY));
for (let i = 1; i <= 6; i++) await hub("assignment", "create", "IMS", `Late ${i}`, riyadh(-i * DAY));

// The student's own account, made from an invite.
await admin.goto(`${base}/admin/invites`);
await admin.click("button.btn-primary");
await admin.waitForSelector("input[readonly]");
const inviteUrl = new URL(await admin.inputValue("input[readonly]"));
const context = await browser.newContext(phone);
const student = await context.newPage();
watch(student, "student");
await student.goto(base + inviteUrl.pathname);
await student.fill("#name", "سارة");
await student.fill("#email", `sara+${Date.now()}@example.com`);
await student.fill("#password", "student-pass-1");
await student.click("button.btn-primary");
await student.waitForURL(`${base}/`);

// ---------- phone ----------
assert.equal(await student.locator("[data-rail]").isVisible(), false, "no side rail on a phone");
assert.equal(await student.locator("[data-tabs] a").count(), 4, "four tabs for a student");
assert.equal(await admin.locator("[data-tabs] a").count(), 5, "and one more for staff");
assert.equal(await student.locator("[data-start]").getAttribute("href"), `/lectures/${lectures[0]}`, "a new student is offered the first lecture");
const day = student.locator(`[data-day='${tomorrow}']`);
assert.equal((await day.locator(".tag").allInnerTexts()).join(), "CST1", "tomorrow's deadline is on tomorrow's day");
assert.equal(await student.locator("[data-day] .tag").count(), 1, "later and overdue ones are not in the week");
assert.equal(await student.locator("li[data-status=overdue]").count(), 2, "two overdue at most");
assert.match(await student.locator("li[data-status=soon]").innerText(), /Due tomorrow/);
assert.match(await student.locator("[data-more-overdue]").innerText(), /4/);
await noSideScroll(student, "home");
await shot(student, "home-phone");
step("Home on a phone: four tabs, first lecture offered, the week strip, two overdue and what is due next");

await student.goto(`${base}/courses`);
await noSideScroll(student, "courses");
await student.locator("li", { hasText: "Control System Theory" }).locator("button[aria-pressed=false]").click();
await student.locator("li", { hasText: "Control System Theory" }).locator("button[aria-pressed=true]").waitFor();
await shot(student, "courses-phone");
await student.locator("a.field", { hasText: "Control System Theory" }).click();
await student.waitForURL(/\/courses\//);
const courseUrl = student.url();
assert.equal(await student.locator("[data-point]").count(), 4, "a point per published lecture, none for the draft");
assert.deepEqual(await student.locator("[data-point]").evaluateAll((els) => els.map((el) => el.getAttribute("href"))), lectures.map((id) => `/lectures/${id}`));
assert.deepEqual(await cut(student, "[data-lecture-title]"), [], "no title is cut");
assert.equal(await student.locator("[data-lecture-title]").first().innerText(), "Introduction to Classical and Modern Control", "the number is not repeated in the title");
await noSideScroll(student, "course");
step("Courses and the course page on a phone: full titles, a point per lecture that opens it");

for (const id of [lectures[0], lectures[2]]) {
  await student.goto(`${base}/lectures/${id}`);
  await student.click("#overview button[aria-pressed=false]");
  await student.waitForSelector("#overview button[aria-pressed=true]");
}
await student.goto(courseUrl);
assert.deepEqual(await student.locator("[data-point]").evaluateAll((els) => els.map((el) => el.dataset.point)), ["done", "next", "done", "ahead"]);
assert.match(await student.locator("main").innerText(), /أُنجز 2 من 4/, "progress is also written in words");
await shot(student, "course-phone");
step("marking lectures done fills their points, in any order");

await student.goto(`${base}/assignments`);
assert.deepEqual(await student.locator("[data-group]").evaluateAll((els) => els.map((el) => [el.dataset.group, el.querySelectorAll("li[data-status]").length])), [["overdue", 6], ["week", 1], ["later", 1]]);
assert.equal(await student.locator("[data-group=overdue] li[data-status]:visible").count(), 3, "older overdue ones wait behind a fold");
await student.locator("[data-group=overdue] summary").click();
assert.equal(await student.locator("[data-group=overdue] li[data-status]:visible").count(), 6);
await noSideScroll(student, "assignments");
await shot(student, "assignments-phone");
await student.locator("[data-group=week] button[role=checkbox]").click();
await student.waitForFunction(() => !document.querySelector("[data-group=week]"));
await student.goto(`${base}/assignments?show=done`);
assert.match(await student.locator("li[data-status=done]").innerText(), /Due tomorrow/);
step("Assignments: overdue, this week, later; done ones apart");

// ---------- laptop, then English ----------
await hub("assignment", "create", "CST1", "Due in three days", riyadh(3 * DAY));
const wide = await browser.newContext({ ...laptop, storageState: await context.storageState() });
const desk = await wide.newPage();
watch(desk, "laptop");
await desk.goto(courseUrl);
assert.equal(await desk.locator("[data-tabs]").isVisible(), false, "no tab bar on a laptop");
assert.deepEqual(await desk.locator("[data-rail-courses] a").evaluateAll((els) => els.map((el) => el.innerText.replace(/\s+/g, " ").trim())), ["CST1 2 / 4"], "the rail lists my courses with their progress");
assert.ok((await desk.locator("main").boundingBox()).width > 1000, "the page uses the width");
assert.deepEqual(await cut(desk, "[data-lecture-title]"), []);
await noSideScroll(desk, "course, laptop");
await shot(desk, "course-laptop");
await desk.goto(`${base}/`);
await noSideScroll(desk, "home, laptop");
await shot(desk, "home-laptop");
await desk.setViewportSize({ width: 1024, height: 768 });
assert.deepEqual(await cut(desk, "[data-day] .tag"), [], "a day's course code is whole on a small laptop");
await noSideScroll(desk, "home, small laptop");
await desk.setViewportSize(laptop.viewport);
await desk.locator("[data-rail] form button").click();
await desk.waitForSelector("html[dir=ltr]");
await noSideScroll(desk, "home, English");
await shot(desk, "home-laptop-en");
await student.goto(courseUrl);
await student.waitForSelector("html[dir=ltr]").catch(() => undefined);
step("a laptop shows the rail with my courses and uses the width, in both languages");

// A course with many lectures draws plain points, not numbers on top of each other.
await admin.goto(`${base}/courses`);
await admin.locator("a.field", { hasText: "Instrumentation" }).click();
await admin.waitForURL(/\/courses\/.+/);
assert.equal(await admin.locator("span[data-point]").count(), 12);
assert.equal(await admin.locator("a[data-point]").count(), 0);
await noSideScroll(admin, "course with 12 lectures");
await shot(admin, "course-12-phone");
step("a course with 12 lectures shows plain points");

// ---------- long names on a real phone ----------
// A line that cannot wrap (a file's name, the lecture of a homework) must not stretch the page: a phone then
// shows only a part of it, and lays the tab bar out below the screen.
const UNBROKEN = "Instrumentation_and_Measurement_Systems_Reference_Book_Second_Edition_2026";
const book = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "redesign-")), "Bentley - Principles of Measurement Systems (4th ed).pdf");
fs.copyFileSync(path.join(root, "tests/e2e/fixtures/slides.pdf"), book);
const longNames = (await Promise.all([["LAB1", "Measurement Laboratory", "Lecture 2: The Accuracy of Measurement Systems in the Steady State"], ["LAB2", UNBROKEN, UNBROKEN]].map(async ([code, title, lectureTitle]) => {
  const course = JSON.parse(await hub("course", "create", code, title, "--json")).id;
  const lecture = JSON.parse(await hub("lecture", "create", code, lectureTitle, "--number", "2", "--json")).id;
  await hub("file", "add", code, book);
  await hub("file", "link", code, UNBROKEN, "https://example.com/book");
  await hub("assignment", "create", code, `Problems of ${lectureTitle}`, `${tomorrow}T23:59`, "--lecture", lecture, "--file", book, "--desc", UNBROKEN);
  return [`/courses/${course}`, `/lectures/${lecture}`];
}))).flat();
const small = { ...devices["Galaxy S9+"], viewport: { width: 360, height: 740 }, deviceScaleFactor: 1 };
/** [page width, bottom of the tab bar] as a phone's browser lays the page out; the screen is 360 × 740. */
const layout = (page) => page.evaluate(() => [document.documentElement.scrollWidth, Math.round(document.querySelector("[data-tabs]").getBoundingClientRect().bottom)].join(" × "));
const people = [
  ["student", context, ["/", "/courses", "/assignments", "/search?q=Measurement", "/settings", "/notifications", ...longNames, ...longNames.filter((url) => url.startsWith("/courses/")).map((url) => `${url}/revision`), ...longNames.filter((url) => url.startsWith("/lectures/")).map((url) => `${url}#train`)]],
  ["staff", adminContext, ["/", "/manage", "/admin", "/admin/jobs", "/admin/storage", "/admin/users", "/admin/invites", "/admin/tokens", ...longNames.map((url) => `/manage${url}`)]],
];
const wrong = (await Promise.all(people.map(async ([who, from, urls]) => {
  const mobile = await browser.newContext({ ...small, storageState: await from.storageState() });
  return Promise.all(urls.map(async (url) => {
    const page = await mobile.newPage();
    watch(page, `${who} (small phone)`);
    await page.goto(base + url, { waitUntil: "networkidle" });
    const size = await layout(page);
    return size === "360 × 740" ? [] : [`${who} ${url}: ${size}`];
  }));
}))).flat(2);
assert.deepEqual(wrong, [], "long names stay inside a phone's screen");
step("long names never make a page wider than the phone, for students and staff");

await desk.goto(`${base}/settings`);
await desk.click("[data-logout]");
await desk.waitForURL(/\/login/);
step("log out from the account page");

assert.deepEqual(problems, [], "no script or hydration errors");
await browser.close();
console.log("redesign e2e: all passed");
