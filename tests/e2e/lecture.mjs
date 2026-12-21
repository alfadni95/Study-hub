// End-to-end check of the lecture page against a running, freshly seeded server: its tabs, old links to a
// part of the page, moving between a question and its slide, the full-screen explanation, two columns on a
// laptop, lectures with only some parts, and when posts count as read.
//
//   BASE_URL=http://localhost:3000 ADMIN_EMAIL=… ADMIN_PASSWORD=… node tests/e2e/lecture.mjs [screenshot-dir]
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
const shots = process.argv[2];
if (shots) fs.mkdirSync(shots, { recursive: true });
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 1 };
const laptop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
const step = (text) => console.log(`✓ ${text}`);
const work = fs.mkdtempSync(path.join(os.tmpdir(), "lecture-"));

let token = "";
function hub(...args) {
  const result = spawnSync(process.execPath, [path.join(root, "tools/hub"), ...args], { cwd: work, encoding: "utf8", env: { ...process.env, HUB_URL: base, HUB_API_TOKEN: token } });
  assert.equal(result.status, 0, `hub ${args.join(" ")} failed:\n${result.stderr}${result.stdout}`);
  return result.stdout;
}
const hubJson = (...args) => JSON.parse(hub(...args, "--json"));

const browser = await chromium.launch();
const problems = [];
const watch = (page, who) => {
  page.on("pageerror", (error) => problems.push(`${who}: ${error.message}`));
  page.on("console", (message) => message.type() === "error" && /hydrat|did not match/i.test(message.text()) && problems.push(`${who}: ${message.text()}`));
  page.on("dialog", (dialog) => dialog.accept());
};
const shot = async (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });
const noSideScroll = async (page, where) =>
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, `${where}: page scrolls sideways`);
/** The panes on screen, by name. */
const panes = (page) => page.locator("[data-pane]:visible").evaluateAll((els) => els.map((el) => el.dataset.pane));
const tabs = (page) => page.locator("[role=tab]:visible").evaluateAll((els) => els.map((el) => el.dataset.tab));
const tab = (page, key) => page.locator(`[role=tab][data-tab=${key}]`);
const selected = (page) => page.locator("[role=tab][aria-selected=true]").evaluateAll((els) => els.map((el) => el.dataset.tab));
const onScreen = (page, selector) => page.waitForFunction((s) => {
  const box = document.querySelector(s)?.getBoundingClientRect();
  return box && box.height > 0 && box.top >= -1 && box.top < innerHeight - 60;
}, selector, { timeout: 10_000 });

// ---------- admin: a full lecture, one with only a pack, one with only a file, one with nothing ----------
const adminContext = await browser.newContext(phone);
const admin = await adminContext.newPage();
watch(admin, "admin");
await admin.goto(`${base}/login`);
await admin.fill("#email", adminEmail);
await admin.fill("#password", adminPassword);
await admin.click("button.btn-primary");
await admin.waitForURL(`${base}/`);
await admin.goto(`${base}/admin/tokens`);
await admin.fill("input[name=name]", "e2e lecture");
await admin.click("form:has(input[name=name]) button[type=submit]");
await admin.waitForSelector("input[readonly]");
token = await admin.inputValue("input[readonly]");
const course = hubJson("course", "create", "CST1", "Control System Theory");
const lecture = hubJson("lecture", "create", "CST1", "Lecture 3: Stability of Linear Systems", "--number", "3");
hub("upload", lecture.id, path.join(root, "tests/fixtures/clip-web.mp4"), path.join(root, "tests/e2e/fixtures/slides.pdf"));
hub("link", lecture.id, "Course book", "https://example.com/book");
const resourceId = hub("pdf", lecture.id, "-o", "slides.pdf").match(/\(resource (\S+)\)/)[1];
const quiz = [2, 3, 4].map((page) => ({ question: `Question about slide ${page}?`, options: ["Stable", "Unstable", "Marginal", "Unknown"], answer: 0, explanation: "All eigenvalues are in the left half plane.", difficulty: "easy", source: { page } }));
const flashcards = [1, 2, 3, 4, 5].map((page) => ({ front: `Term ${page}`, back: `Meaning of $x_${page}$`, source: { page } }));
const summary = Array.from({ length: 12 }, (_, i) => `## Topic ${i + 1}\n- $\\dot x = A x$ decays when every eigenvalue is negative\n- The Lyapunov equation has one positive solution`).join("\n");
const html = (title) => `<!doctype html><html><head><meta name="viewport" content="width=device-width"></head><body><h1>${title}</h1><nav><a href="#end">The end</a></nav><input id="answer"><p style="height:3000px">long</p><h2 id="end">The end</h2><a href="#top">Back to top</a></body></html>`;
const parts = {
  "objectives.json": JSON.stringify(["Decide stability from the eigenvalues", "Solve the Lyapunov equation", "Read a phase portrait"]),
  "summary.txt": "A linear system is stable when its eigenvalues are in the left half plane.",
  "general-summary.md": summary,
  "quiz.json": JSON.stringify(quiz),
  "flashcards.json": JSON.stringify(flashcards),
  "board.html": html("Board"),
};
const folder = path.join(work, "pack");
fs.mkdirSync(folder);
for (const [name, text] of Object.entries(parts)) fs.writeFileSync(path.join(folder, name), text);
hub("pack", "put", lecture.id, folder);
fs.writeFileSync(path.join(work, "explainer.html"), html("Explanation"));
fs.writeFileSync(path.join(work, "mindmap.html"), html("Mind map"));
fs.writeFileSync(path.join(work, "notes.json"), JSON.stringify({ resourceId, slides: [1, 2, 3].map((page) => ({ page, title: `الشريحة ${page}`, translation: "النظام مستقر.", explanation: "- كل الأنماط تتلاشى" })) }));
await admin.setViewportSize({ width: 600, height: 900 });
await admin.screenshot({ path: path.join(work, "infographic.png") });
await admin.setViewportSize(phone.viewport);
for (const [part, file] of [["explainer", "explainer.html"], ["mindmap", "mindmap.html"], ["slideNotes", "notes.json"], ["infographic", "infographic.png"]]) hub("pack", "part", lecture.id, part, file);
const due = new Date(Date.now() + 3 * 3_600_000 + 50 * 3_600_000).toISOString().slice(0, 16);
hub("assignment", "create", "CST1", "Homework 3", due, "--lecture", lecture.id, "--desc", "Solve problems 1 to 4.");
const packOnly = hubJson("lecture", "create", "CST1", "Only a pack", "--number", "4");
hub("pack", "put", packOnly.id, folder);
const fileOnly = hubJson("lecture", "create", "CST1", "Only slides", "--number", "5");
hub("upload", fileOnly.id, path.join(root, "tests/e2e/fixtures/slides.pdf"));
const empty = hubJson("lecture", "create", "CST1", "Nothing yet", "--number", "6");
const urlOf = (item) => `${base}/lectures/${item.id}`;

await admin.goto(`${base}/admin/invites`);
await admin.click("button.btn-primary");
await admin.waitForSelector("input[readonly]");
const invite = base + new URL(await admin.inputValue("input[readonly]")).pathname;
const context = await browser.newContext(phone);
const student = await context.newPage();
watch(student, "student");
await student.goto(invite);
await student.fill("#name", "سارة");
await student.fill("#email", `sara+${Date.now()}@example.com`);
await student.fill("#password", "student-pass-1");
await student.click("button.btn-primary");
await student.waitForURL(`${base}/`);
await admin.goto(urlOf(lecture));
await admin.waitForFunction(() => document.querySelector("#watch video"), null, { timeout: 60_000 });
step("setup: a full lecture (video, slides, link, every pack part, homework), and three with only some parts");

// ---------- phone: one tab at a time ----------
await student.goto(urlOf(lecture));
await student.waitForSelector("#slides canvas", { timeout: 60_000 });
assert.deepEqual(await tabs(student), ["lecture", "learn", "train", "talk"]);
assert.deepEqual(await tab(student, "lecture").locator("..").locator("[role=tab]").allInnerTexts(), ["المحاضرة", "الشرح", "التدريب", "النقاش"]);
assert.deepEqual([await panes(student), await selected(student)], [["lecture"], ["lecture"]]);
assert.equal(await student.locator("h1").innerText(), "Stability of Linear Systems", "the number is not repeated in the title");
assert.match(await student.locator("#overview").innerText(), /CST1[\s\S]*المحاضرة 3/);
assert.match(await student.locator('#overview a[href="#homework"]').innerText(), /الواجب.*يوم/, "the homework's deadline is at the top");
const screens = await student.evaluate(() => document.documentElement.scrollHeight / innerHeight);
assert.ok(screens < 2.5, `the page opens on under two and a half screens (${screens.toFixed(1)})`);
await shot(student, "1-lecture-phone");
for (const key of ["learn", "train", "talk", "lecture"]) {
  await tab(student, key).click();
  assert.deepEqual([await panes(student), await selected(student)], [[key], [key]]);
  assert.equal(await student.evaluate(() => location.hash), `#${key}`);
  await noSideScroll(student, `phone, ${key}`);
  await shot(student, `2-${key}-phone`);
}
await tab(student, "lecture").focus();
await student.keyboard.press("ArrowLeft");
assert.deepEqual(await selected(student), ["learn"], "in Arabic the left arrow is the next tab");
await student.keyboard.press("End");
assert.deepEqual(await selected(student), ["talk"]);
step(`phone: four tabs, one at a time, by touch or keyboard; the page opens on ${screens.toFixed(1)} screens`);

// ---------- a tab survives a reload and Back; its place is kept while visiting another ----------
await tab(student, "learn").click();
await student.reload();
await student.waitForFunction(() => document.querySelector("[data-tab=learn]")?.getAttribute("aria-selected") === "true");
assert.deepEqual(await panes(student), ["learn"], "after a reload");
await student.click("#overview a[aria-label='رجوع']");
await student.waitForURL(/\/courses\//);
await student.goBack();
await student.waitForFunction(() => document.querySelector("[data-tab=learn]")?.getAttribute("aria-selected") === "true");
await student.locator("#general-summary").scrollIntoViewIfNeeded();
await student.evaluate(() => scrollBy(0, 300));
const place = await student.evaluate(() => Math.round(scrollY));
await tab(student, "train").click();
assert.ok(Math.abs(await tab(student, "train").evaluate((el) => el.getBoundingClientRect().top)) < 3, "another tab opens at its start, under the strip");
await tab(student, "learn").click();
assert.equal(await student.evaluate(() => Math.round(scrollY)), place, "coming back returns to the same line");
step("a tab survives a reload and Back, and returns to the line the student left");

// ---------- old links open the right tab at the right part ----------
const where = { watch: "lecture", slides: "lecture", links: "lecture", "pack-overview": "learn", explainer: "learn", board: "learn", mindmap: "learn", infographic: "learn", "general-summary": "learn", quiz: "train", flashcards: "train", homework: "train", notes: "talk", discussion: "talk" };
await Promise.all([0, 1, 2].map(async (worker) => {
  const page = await context.newPage();
  watch(page, "links");
  for (const [id, key] of Object.entries(where).filter((_, i) => i % 3 === worker)) {
    await page.goto("about:blank");
    await page.goto(`${urlOf(lecture)}#${id}`);
    await onScreen(page, `#${id}`).catch(() => assert.fail(`#${id} is not on screen`));
    assert.deepEqual(await panes(page), [key], `#${id} opens «${key}»`);
  }
  await page.close();
}));
await student.goto(urlOf(lecture));
await student.locator('#overview a[href="#homework"]').click();
await onScreen(student, "#homework");
assert.deepEqual(await panes(student), ["train"]);
step(`${Object.keys(where).length} old links (#quiz, #slides…) each open their tab at their part`);

// ---------- note, slide of a question, and Back ----------
await student.goto(urlOf(lecture));
await student.waitForSelector("#slides canvas");
await student.evaluate(() => { document.querySelector("#slides canvas").dataset.mine = "yes"; });
await student.locator("#watch video").evaluate(async (el) => { el.muted = true; el.loop = true; await el.play(); });
await student.locator("#slides [data-add-note]").click();
assert.deepEqual(await panes(student), ["talk"], "«أضف ملاحظة» opens the notes");
assert.match(await student.locator("#notes [data-anchor]").getAttribute("data-anchor"), /1/);
assert.equal(await student.evaluate(() => document.activeElement.closest("#notes")?.id), "notes", "ready to type");
await onScreen(student, "#notes textarea");
assert.equal(await student.locator("#watch video").evaluate((el) => el.paused), false, "the recording keeps playing");
await student.goBack();
await student.waitForFunction(() => document.querySelector("[data-pane=lecture]").getClientRects().length > 0);
assert.equal(await student.locator("#slides canvas[data-mine=yes]").count(), 1, "the slide was not loaded again");
await tab(student, "train").click();
await student.locator("#quiz button.btn-primary").click();
await student.locator("#quiz [data-option='1']").click();
await student.locator("#quiz button:has-text('انظر الشريحة')").click();
assert.deepEqual(await panes(student), ["lecture"]);
await student.waitForFunction(() => document.querySelector("#slides input[type=number]").value === "2");
await onScreen(student, "#slides canvas");
await student.goBack();
await student.waitForFunction(() => document.querySelector("[data-pane=train]").getClientRects().length > 0);
await onScreen(student, "#quiz [data-option='1']");
assert.equal(await student.locator("#quiz button:has-text('انظر الشريحة')").count(), 1, "the answered question is still there");
step("phone: a note opens the notes, «انظر الشريحة 2» goes to the slide, and Back returns to the question");

// ---------- the explanation opens over the whole screen ----------
await tab(student, "learn").click();
await student.locator("#explainer button.btn-primary").click();
const dialog = student.locator("#explainer dialog");
await dialog.waitFor();
const frame = student.frameLocator("#explainer iframe");
await frame.locator("h1").waitFor();
assert.deepEqual(await dialog.evaluate((el) => { const box = el.getBoundingClientRect(); return [box.left, box.top, box.width, box.height]; }), [0, 0, 390, 844]);
await frame.locator("#answer").fill("x = 5");
await shot(student, "3-explainer-phone");
await dialog.locator("button").click();
await dialog.waitFor({ state: "hidden" });
await student.locator("#explainer button.btn-primary").click();
await dialog.waitFor();
assert.equal(await frame.locator("#answer").inputValue(), "x = 5", "closing keeps what the student did");
await student.goBack();
await dialog.waitFor({ state: "hidden" });
assert.deepEqual([student.url(), await panes(student)], [`${urlOf(lecture)}#learn`, ["learn"]], "the phone's Back closes it and stays on the lecture");
step("the explanation covers the screen, keeps its state when closed, and Back closes it");

// Its table of contents: the links scroll inside it (they must not load the site in the frame), and leave no
// steps behind, so one Back still leaves the lecture.
await student.goto(`${base}/courses/${course.id}`);
await student.goto(`${urlOf(lecture)}#learn`);
await student.locator("#explainer button.btn-primary").click();
await dialog.waitFor();
await frame.locator("#answer").fill("still here");
await frame.locator("a[href='#end']").click();
await frame.locator("#end").waitFor();
await student.waitForTimeout(300);
assert.equal(await frame.locator("#answer").inputValue(), "still here", "a contents link stays in the explanation");
assert.ok((await frame.locator("#end").boundingBox()).y < 844, "and goes to its part");
await frame.locator("a[href='#top']").click();
await student.waitForTimeout(300);
assert.ok((await frame.locator("h1").boundingBox()).y > 0, "«back to top» goes to the top");
await dialog.locator("button").click();
await dialog.waitFor({ state: "hidden" });
await student.waitForTimeout(300);
await student.goBack();
await student.waitForURL(`**/courses/${course.id}`);
step("the explanation's table of contents works, and Back then leaves the lecture");

// On a slow connection the student opens it, then goes to another tab before it arrives.
await student.goto(`${urlOf(lecture)}#learn`);
await student.reload(); // nothing kept from before
let arrive;
await student.route("**/api/packs/*/explainer", async (route) => { await new Promise((resolve) => (arrive = resolve)); await route.continue(); });
await student.locator("#explainer button.btn-primary").click();
await tab(student, "train").click();
const arrived = student.waitForResponse("**/api/packs/*/explainer");
arrive();
await (await arrived).finished();
await student.waitForTimeout(300);
assert.equal(await dialog.evaluate((el) => el.open), false, "it does not open over a tab the student has moved to");
await tab(student, "learn").click({ timeout: 3000 });
await student.locator("#explainer button.btn-primary").click();
await dialog.waitFor();
await dialog.locator("button").click();
await dialog.waitFor({ state: "hidden" });
await student.unroute("**/api/packs/*/explainer");
step("an explanation that arrives late never blocks the page");

// ---------- laptop: the lecture beside the rest ----------
const wide = await browser.newContext({ ...laptop, storageState: await context.storageState() });
const desk = await wide.newPage();
watch(desk, "laptop");
await desk.goto(urlOf(lecture));
await desk.waitForSelector("#slides canvas", { timeout: 60_000 });
assert.deepEqual([await tabs(desk), await panes(desk), await selected(desk)], [["learn", "train", "talk"], ["lecture", "learn"], ["learn"]]);
const [material, side] = [await desk.locator("[data-pane=lecture]").boundingBox(), await desk.locator("[data-pane=learn]").boundingBox()];
assert.ok(material.x > side.x + side.width, "in Arabic the lecture is on the right");
assert.ok(material.width > side.width, "and wider");
await noSideScroll(desk, "laptop, learn");
await shot(desk, "4-learn-laptop");
await tab(desk, "train").click();
await desk.locator("#quiz button.btn-primary").click();
await desk.locator("#quiz [data-option='0']").click();
const before = await desk.locator("#quiz [data-option='0']").boundingBox();
await desk.locator("#quiz button:has-text('انظر الشريحة')").click();
await desk.waitForFunction(() => document.querySelector("#slides input[type=number]").value === "2");
await onScreen(desk, "#slides canvas");
await desk.waitForTimeout(700); // a smooth scroll would have ended
assert.deepEqual(await desk.locator("#quiz [data-option='0']").boundingBox(), before, "the question did not move");
await shot(desk, "5-train-laptop");
const slideWidth = async () => (await desk.locator("#slides canvas").boundingBox()).width;
const inPage = await slideWidth();
await desk.locator("#slides [data-fullscreen]").click();
await desk.waitForFunction((width) => document.querySelector("#slides canvas")?.getBoundingClientRect().width > width * 1.5, inPage);
const fullSlide = await desk.locator("#slides canvas").boundingBox();
assert.ok(fullSlide.y >= 0 && fullSlide.y + fullSlide.height <= 900 && fullSlide.width <= 1440, "a full-screen slide is seen whole");
await desk.keyboard.press("ArrowRight");
await desk.waitForFunction(() => document.querySelector("#slides input[type=number]").value === "3");
await shot(desk, "7-slide-fullscreen");
await desk.locator("#slides [data-fullscreen]").click();
await desk.waitForFunction((width) => Math.abs((document.querySelector("#slides canvas")?.getBoundingClientRect().width ?? 0) - width) < 2, inPage);
await desk.locator("[data-pane=lecture] [data-add-note]").click();
assert.deepEqual(await panes(desk), ["lecture", "talk"]);
await noSideScroll(desk, "laptop, talk");
await desk.goto("about:blank");
await desk.goto(`${urlOf(lecture)}#flashcards`);
await onScreen(desk, "#flashcards");
assert.deepEqual(await panes(desk), ["lecture", "train"]);
step("laptop: the lecture stays beside the other tabs; opening a question's slide does not move the question; slides open in full screen");

// ---------- lectures with only some parts ----------
for (const [page, name] of [[student, "phone"], [desk, "laptop"]]) {
  await page.goto(urlOf(packOnly));
  assert.deepEqual([await tabs(page), await panes(page)], [["learn", "train", "talk"], ["learn"]], `only a pack, ${name}`);
  assert.equal(await page.locator("#notes").count(), 0);
  await noSideScroll(page, `only a pack, ${name}`);
  await page.goto(urlOf(empty));
  assert.deepEqual([await tabs(page), await panes(page)], [[], ["talk"]], `nothing yet, ${name}`);
  assert.match(await page.locator("main").innerText(), /لم تُضف مواد/);
}
assert.ok((await desk.locator("[data-pane=talk]").boundingBox()).width < 800, "one readable column when there is nothing beside it");
await student.goto(urlOf(fileOnly));
assert.deepEqual([await tabs(student), await panes(student)], [["lecture", "talk"], ["lecture"]]);
await desk.goto(urlOf(fileOnly));
assert.deepEqual([await tabs(desk), await panes(desk)], [[], ["lecture", "talk"]], "a single part beside the slides needs no tabs");
step("lectures without files or without a pack show no empty tab and no empty column");

// ---------- posts count as read when seen ----------
await admin.goto(`${urlOf(lecture)}#discussion`);
await admin.locator("#discussion form textarea[name=text]").fill("When is the homework discussed?");
await admin.locator("#discussion form button[type=submit]").click();
await admin.locator("#discussion [data-post]").waitFor();
const unread = `a[href='/lectures/${lecture.id}'] [data-unread]`;
const polls = [];
student.on("request", (request) => request.method() === "POST" && request.headers()["next-action"] && polls.push(request.url()));
await student.goto(urlOf(lecture));
await student.waitForSelector("#slides canvas");
assert.equal(await tab(student, "talk").locator("[data-new]").getAttribute("data-new"), "1", "the tab says how many are new");
polls.length = 0;
await student.evaluate(() => window.dispatchEvent(new Event("focus")));
await student.waitForTimeout(500);
assert.equal(polls.length, 0, "the discussion is not refreshed while it is not on screen");
await student.goto(`${base}/courses/${course.id}`);
assert.equal(await student.locator(unread).getAttribute("data-unread"), "1", "opening the lecture does not mark the post as read");
await student.goto(urlOf(lecture));
await tab(student, "talk").click();
await student.locator("#discussion [data-post]").scrollIntoViewIfNeeded();
await tab(student, "talk").locator("[data-new]").waitFor({ state: "detached" });
await student.goto(`${base}/courses/${course.id}`);
assert.equal(await student.locator(unread).count(), 0, "seeing it does");
step("a new post is counted on the tab, and is read only once the discussion is on screen");

// ---------- a notification opens the discussion; English ----------
await student.goto(`${urlOf(lecture)}#discussion`);
await student.locator("#discussion form textarea[name=text]").fill("Can we use Lyapunov?");
await student.locator("#discussion form button[type=submit]").click();
await student.locator("#discussion [data-post]", { hasText: "Lyapunov?" }).waitFor();
await admin.reload();
const post = admin.locator("#discussion [data-post]", { hasText: "Lyapunov?" });
await post.locator("button:has-text('رد')").click();
await post.locator("textarea").fill("Yes.");
await post.locator("button:has-text('إرسال')").click();
await post.locator("[data-reply]").waitFor();
await student.goto(`${base}/notifications`);
await student.locator("[data-notification=REPLY] a").click();
await student.waitForURL(`${urlOf(lecture)}#discussion`);
await student.waitForFunction(() => document.querySelector("[data-pane=talk]")?.getClientRects().length > 0);
await onScreen(student, "#discussion");
await desk.goto(`${base}/settings`);
await desk.click("button[value=en]");
await desk.waitForSelector("html[dir=ltr]");
await desk.goto(urlOf(lecture));
await desk.waitForSelector("#slides canvas");
assert.deepEqual(await desk.locator("[role=tab]:visible").allInnerTexts(), ["Learn", "Practice", "Discuss"]);
const [first, second] = [await desk.locator("[data-pane=lecture]").boundingBox(), await desk.locator("[data-pane=learn]").boundingBox()];
assert.ok(first.x < second.x, "in English the lecture is on the left");
await noSideScroll(desk, "laptop, English");
await shot(desk, "6-learn-laptop-en");
await context.addCookies([{ name: "sh_locale", value: "en", url: base }]);
await student.setViewportSize({ width: 320, height: 640 });
await student.goto(urlOf(lecture));
assert.equal(await student.locator("html").getAttribute("dir"), "ltr");
for (const key of ["lecture", "learn", "train", "talk"]) {
  await tab(student, key).click();
  await noSideScroll(student, `320px, English, ${key}`);
}
assert.deepEqual(await student.locator("[role=tab]").evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent)), [], "tab names fit on the smallest phone");
step("a reply's notification opens the discussion; English mirrors the columns; 320px fits");

assert.deepEqual(problems, [], "no script or hydration errors");
await browser.close();
console.log("lecture e2e: all passed");
