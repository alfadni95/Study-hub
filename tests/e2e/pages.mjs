// End-to-end check of the pages around the lectures, against a running, freshly seeded server: account,
// search, notifications, revision, login and invite, and the look of the manage and admin pages.
//
//   BASE_URL=http://localhost:3000 ADMIN_EMAIL=… ADMIN_PASSWORD=… node tests/e2e/pages.mjs [screenshot-dir]
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const adminEmail = process.env.ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.ADMIN_PASSWORD ?? "admin-pass-123";
const root = path.resolve(import.meta.dirname, "../..");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "pages-"));
const shots = process.argv[2];
if (shots) fs.mkdirSync(shots, { recursive: true });
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 1 };
const step = (text) => console.log(`✓ ${text}`);

const browser = await chromium.launch();
const problems = [];
const watch = (page, who) => {
  page.on("pageerror", (error) => problems.push(`${who}: ${error.message}`));
  page.on("console", (message) => message.type() === "error" && /hydrat|did not match/i.test(message.text()) && problems.push(`${who}: ${message.text()}`));
};
const shot = async (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });
/** Text that is wider than its box, i.e. cut with "…". */
const cut = (page, selector) => page.locator(selector).evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent));
/** The titles on the page; fails when there are none, or when one is cut. */
async function fullTitles(page, where) {
  const titles = await page.locator("[data-lecture-title]").allInnerTexts();
  assert.ok(titles.length > 0, `${where}: titles are shown`);
  assert.deepEqual(await cut(page, "[data-lecture-title]"), [], `${where}: no title is cut`);
  return titles;
}
const screens = (page) => page.evaluate(() => document.documentElement.scrollHeight / window.innerHeight);
/** The colour number of the first tag inside `selector`. */
const channelOf = (page, selector) => page.locator(`${selector} .tag`).first().getAttribute("data-ch");

// ---------- login, before anything else: a visitor without an account ----------
const visitor = await (await browser.newContext({ ...phone, viewport: { width: 360, height: 640 }, colorScheme: "dark" })).newPage();
watch(visitor, "visitor");
await visitor.goto(`${base}/login`);
assert.equal(await visitor.locator("[data-traces] path").count(), 6, "the six signals run on the login screen");
assert.equal(await visitor.locator("[data-traces]").getAttribute("aria-hidden"), "true", "and are not read out");
const button = await visitor.locator("main button.btn-primary").boundingBox();
assert.ok(button.y + button.height <= 640, "the whole form is on the first screen of a small phone");
await visitor.fill("#email", "nobody@example.com");
await visitor.fill("#password", "wrong-password");
await visitor.click("main button.btn-primary");
await visitor.locator("main [role=alert]").waitFor();
assert.equal(await visitor.inputValue("#email"), "nobody@example.com", "the address stays after a wrong password");
assert.equal(await visitor.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "login: no sideways scroll");
await shot(visitor, "login-dark");
await visitor.setViewportSize({ width: 1440, height: 900 });
assert.ok((await screens(visitor)) <= 1, "on a laptop the login page fits the screen");
await visitor.setViewportSize({ width: 360, height: 640 });
await visitor.goto(`${base}/invite/not-a-real-invite`);
await visitor.locator("main [role=alert]").waitFor();
await visitor.click("main a[href='/login']");
await visitor.waitForURL(`${base}/login`);
step("login: the six signals, the form on the first screen, a wrong password reported; a dead invite leads to login");

// ---------- admin: two courses, a study pack in two lectures, a deadline today ----------
const adminContext = await browser.newContext(phone);
const admin = await adminContext.newPage();
watch(admin, "admin");
await admin.goto(`${base}/login`);
await admin.fill("#email", adminEmail);
await admin.fill("#password", adminPassword);
await admin.click("button.btn-primary");
await admin.waitForURL(`${base}/`);
await admin.goto(`${base}/admin/tokens`);
await admin.fill("input[name=name]", "e2e pages");
await admin.click("form:has(input[name=name]) button[type=submit]");
await admin.waitForSelector("input[readonly]");
const token = await admin.inputValue("input[readonly]");
const run = promisify(execFile);
const hub = async (...args) => (await run(process.execPath, [path.join(root, "tools/hub"), ...args], { env: { ...process.env, HUB_URL: base, HUB_API_TOKEN: token } })).stdout;
const create = async (...args) => JSON.parse(await hub(...args, "--json")).id;
const cst = await create("course", "create", "CST1", "Control System Theory");
const ims = await create("course", "create", "IMS", "Instrumentation & Measurement Systems");

await admin.goto(`${base}/admin/invites`);
await admin.click("button.btn-primary");
await admin.waitForSelector("input[readonly]");
const invite = base + new URL(await admin.inputValue("input[readonly]")).pathname;
const context = await browser.newContext(phone);
const student = await context.newPage();
watch(student, "student");
await student.goto(invite);
const email = `sara+${Date.now()}@example.com`;
await student.fill("#name", "سارة");
await student.fill("#email", email);
await student.fill("#password", "student-pass-1");
await shot(student, "invite");
await student.click("button.btn-primary");
await student.waitForURL(`${base}/`);

const TITLES = ["Lecture 1 : Introduction to Classical and Modern Control Systems", "Lecture 2 : Modelling and State Space Description of Dynamic Systems"];
const lectures = [];
for (const [i, title] of TITLES.entries()) lectures.push(await create("lecture", "create", "CST1", title, "--number", String(i + 1)));
const other = await create("lecture", "create", "IMS", "Lecture 1: Static Characteristics of Measurement System Elements", "--number", "1");
const riyadh = (ms) => new Date(Date.now() + 3 * 3_600_000 + ms).toISOString().slice(0, 16);
await hub("assignment", "create", "IMS", "Problems of the static characteristics of measurement system elements", riyadh(5 * 3_600_000), "--lecture", other);
const pack = path.join(work, "pack");
fs.mkdirSync(pack);
for (const [i, id] of lectures.entries()) {
  const parts = {
    "objectives.json": JSON.stringify(["Explain one", "Explain two", "Explain three"]),
    "summary.txt": "Short summary.",
    "board.html": "<!doctype html><html><body>board</body></html>",
    "quiz.json": JSON.stringify([1, 2, 3].map((n) => ({ question: `L${i + 1} question ${n}?`, options: ["Right", "Wrong a", "Wrong b", "Wrong c"], answer: 0, explanation: `Because ${n}.`, difficulty: "easy", source: { page: 1 } }))),
    "flashcards.json": JSON.stringify([1, 2, 3, 4, 5].map((n) => ({ front: `L${i + 1} term ${n}`, back: `Meaning ${n}`, source: { page: 1 } }))),
  };
  for (const [name, text] of Object.entries(parts)) fs.writeFileSync(path.join(pack, name), text);
  await hub("pack", "put", id, pack);
}

// ---------- notifications ----------
await student.goto(`${base}/`);
const bell = student.locator("header a[href='/notifications']");
assert.equal(await bell.getAttribute("data-bell"), "4", "three lectures and a deadline");
await bell.click();
await student.waitForURL(`${base}/notifications`);
await student.waitForFunction(() => document.querySelector("header [data-bell]").dataset.bell === "0");
assert.equal(await student.locator("[data-notification] [data-new]").count(), 4, "the new ones stay marked after the bell drops to zero");
assert.equal(await student.locator("[data-new]").first().innerText(), "جديد", "and in words");
const news = student.locator("[data-notification=NEW_LECTURE]", { hasText: "Modelling" });
assert.match(await news.innerText(), /2\. Modelling and State Space Description of Dynamic Systems/, "the full title, without «Lecture 2» twice");
assert.notEqual(await channelOf(student, "[data-notification=DEADLINE]"), null, "the deadline's course has its colour");
assert.equal(await news.locator(".tag").innerText(), "CST1");
assert.equal(await student.locator("[data-notification=DEADLINE] .tag").innerText(), "IMS");
await shot(student, "notifications");
await student.reload();
assert.equal(await student.locator("[data-notification]").count(), 4);
assert.equal(await student.locator("[data-new]").count(), 0, "on the next visit nothing is new");
step("notifications: the course's tag, full titles, and «جديد» for the whole visit");

// ---------- search ----------
await student.goto(`${base}/search?q=${encodeURIComponent("systems")}`);
const titles = await fullTitles(student, "search");
assert.ok(titles.includes("1. Introduction to Classical and Modern Control Systems"), titles.join(" | "));
const hit = student.locator("[data-results=lectures] li", { hasText: "Modelling" });
assert.equal(await hit.locator(".tag").innerText(), "CST1");
assert.equal(await student.inputValue("input[name=q]"), "systems", "the words stay in the box");
assert.equal(await student.locator("input[name=q]").evaluate((el) => getComputedStyle(el).outlineStyle), "none", "the search box shows its focus once, on the box");
await shot(student, "search");
await hit.locator("a").click();
await student.waitForURL(`${base}/lectures/${lectures[1]}`);
step("search: the course's tag and the full title of each lecture");

// ---------- account ----------
await student.goto(`${base}/courses`);
await student.locator("li", { hasText: "Control System Theory" }).locator("button[aria-pressed=false]").click();
await student.locator("li", { hasText: "Control System Theory" }).locator("button[aria-pressed=true]").waitFor();
await student.goto(`${base}/settings`);
await student.locator("[data-push=settings]:not([data-state=checking])").waitFor();
assert.ok((await screens(student)) <= 1.5, `the account page is ${(await screens(student)).toFixed(2)} screens`);
assert.match(await student.locator("main").innerText(), new RegExp(`سارة[\\s\\S]*${email.replace("+", "\\+")}`));
assert.deepEqual(await student.locator("[data-my-courses] .tag").allInnerTexts(), ["CST1"], "my courses, not all of them");
assert.equal(await student.locator("#current").isVisible(), false, "the password form is folded");
await shot(student, "account");
await student.click("[data-password] summary");
await student.fill("#current", "not-my-password");
await student.fill("#new", "student-pass-2");
await student.click("[data-password] button[type=submit]");
await student.locator("[data-password] [role=alert]").waitFor();
await student.fill("#current", "student-pass-1");
await student.click("[data-password] button[type=submit]");
await student.locator("[data-password] [role=status]").waitFor();
await student.locator("[data-theme-choice=dark]").click();
await student.waitForFunction(() => document.documentElement.dataset.theme === "dark");
const plainTag = await student.evaluate(() => {
  const tag = Object.assign(document.createElement("span"), { className: "tag", textContent: "OLD1" });
  document.querySelector("main").append(tag);
  const colours = [getComputedStyle(tag).color, getComputedStyle(document.body).color];
  tag.remove();
  return colours;
});
assert.equal(plainTag[0], plainTag[1], "the code of a course that was deleted (no colour) can be read in the dark theme");
await student.click("button[value=en]");
await student.waitForSelector("html[dir=ltr]");
assert.equal(new URL(student.url()).pathname, "/settings", "changing the language stays on the page");
await shot(student, "account-dark-en");
await student.click("button[value=ar]");
await student.waitForSelector("html[dir=rtl]");
await student.locator("[data-theme-choice=system]").click();
await student.click("[data-logout]");
await student.waitForURL(`${base}/login`);
await student.fill("#email", email);
await student.fill("#password", "student-pass-2");
await student.click("button.btn-primary");
await student.waitForURL(`${base}/`);
step("account: under a screen and a half; my courses in colour; a wrong password reported, the new one works; theme and language");

// ---------- revision ----------
await student.goto(`${base}/courses/${cst}/revision`);
assert.deepEqual((await fullTitles(student, "revision")).map((title) => title.split(" ")[0]), ["Introduction", "Modelling"]);
assert.match(await student.locator("label", { hasText: "Modelling" }).innerText(), /3 [\s\S]*5 /, "what each lecture holds: 3 questions, 5 cards");
await shot(student, "revision-choose");
await student.locator("label", { hasText: "Modelling" }).click();
await student.click("[data-start]");
const item = student.locator("[data-revision-item]");
await item.waitFor();
const progress = () => student.locator("[data-progress]").getAttribute("data-progress");
assert.equal(await progress(), "0/8", "three questions and five cards of the chosen lecture");
const asked = { quiz: 0, card: 0 };
let again = null;
for (let i = 0; i < 12 && (await item.count()) > 0; i++) {
  const kind = await item.getAttribute("data-revision-item");
  asked[kind] += 1;
  if (kind === "quiz") {
    const wrong = asked.quiz === 1;
    await item.locator(`[data-option='${wrong ? 1 : 0}']`).click();
    await item.locator("[role=status]").waitFor();
    assert.equal(await item.locator("[data-option='0'] svg").count(), 1, "the right answer has a mark, not only a colour");
    assert.equal(await item.locator("[data-option='1'] svg").count(), wrong ? 1 : 0, "and so has a wrong choice");
    if (wrong) await shot(student, "revision-question");
    await item.locator("[role=status] .btn-primary").click();
  } else {
    const front = await item.locator("[data-side=front]").innerText();
    await item.locator("[data-side=front]").click();
    await item.locator("[data-side=back]").waitFor();
    if (!again) await shot(student, "revision-card");
    assert.equal(await item.locator("[data-again]").evaluate((el) => el.classList.contains("btn-danger")), false, "not knowing a card is not an error");
    const before = await progress();
    if (!again) {
      again = front;
      await item.locator("[data-again]").click();
      assert.equal(await progress(), before, "«again» does not count as done");
    } else {
      await item.locator("[data-again] + button").click();
    }
  }
}
assert.deepEqual(asked, { quiz: 3, card: 6 }, "the card answered «again» came back once");
const done = student.locator("[data-revision-done]");
await done.waitFor();
assert.equal(await done.locator("[data-lecture-score]").getAttribute("data-lecture-score"), "2/3");
assert.deepEqual(await fullTitles(student, "revision result"), ["1. Introduction to Classical and Modern Control Systems"]);
await shot(student, "revision-done");
await done.locator("button.btn-primary").click();
assert.equal(await progress(), "0/1", "only the wrong one is asked again");
await item.locator("[data-option='0']").click();
await item.locator("[role=status] .btn-primary").click();
assert.equal(await done.locator("[data-lecture-score]").getAttribute("data-lecture-score"), "1/1");
step("revision: full titles with their contents, marks beside the colours, «again» brings the card back, the result per lecture");

// ---------- manage and admin ----------
await admin.goto(`${base}/manage/courses/${cst}`);
await fullTitles(admin, "manage course");
const order = await admin.locator("main h2, main summary").allInnerTexts();
assert.deepEqual(order, ["المحاضرات", "ملفات المادة", "محاضرة جديدة", "الواجبات", "واجب جديد", "تعديل المقرر"], "the parts keep their order");
await shot(admin, "manage-course");
await admin.goto(`${base}/manage/courses/${ims}`);
assert.deepEqual(await cut(admin, "[data-assignment-title]"), []);
assert.equal(await admin.locator("[data-assignment-title]").count(), 1);
await admin.goto(`${base}/manage/lectures/${lectures[0]}`);
assert.deepEqual((await admin.locator("main h2").allInnerTexts()).slice(0, 2), ["تعديل المحاضرة", "المواد"]);
await shot(admin, "manage-lecture");
await admin.goto(`${base}/manage`);
assert.deepEqual(await admin.locator("main .tag").allInnerTexts(), ["CST1", "IMS"]);
await shot(admin, "manage");
await admin.goto(`${base}/admin/users`);
const row = admin.locator("main li", { hasText: email });
assert.match(await row.innerText(), /سارة/);
await shot(admin, "admin-users");
step("manage and admin: full titles, the same order, the new look");

assert.deepEqual(problems, [], "no script or hydration errors");
await browser.close();
console.log("pages e2e: all passed");
