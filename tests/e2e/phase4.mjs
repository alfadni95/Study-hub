// End-to-end check of Phase 4 against a running, freshly seeded server, on phones:
// discussion (question with maths, a photo, time and page links, reply, answer, pin, note sharing,
// unread badge), notifications, search, revision mode, theme and PWA.
//
//   BASE_URL=http://localhost:3000 ADMIN_EMAIL=… ADMIN_PASSWORD=… node tests/e2e/phase4.mjs [screenshot-dir]
//
// Needs ffmpeg and the Playwright installed on the machine.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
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
const root = path.resolve(import.meta.dirname, "../..");
const fixtures = path.join(import.meta.dirname, "fixtures");
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: shots ? 2 : 1 };
const step = (text) => console.log(`✓ ${text}`);
const shot = async (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });
const work = fs.mkdtempSync(path.join(os.tmpdir(), "phase4-"));

// A real JPEG with an EXIF block carrying a fake GPS position, as a phone camera would write it.
const plain = path.join(work, "plain.jpg");
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=320x240", "-frames:v", "1", plain]);
const exif = Buffer.from("Exif\0\0GPS-SECRET-24.71N-46.67E", "latin1");
const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 0xff]), exif]);
const jpegBytes = fs.readFileSync(plain);
const photo = path.join(work, "working.jpg");
fs.writeFileSync(photo, Buffer.concat([jpegBytes.subarray(0, 2), app1, jpegBytes.subarray(2)]));

// ---------- tools/hub ----------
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
async function invite(adminPage, role) {
  await adminPage.goto(`${base}/admin/invites`);
  await adminPage.selectOption("#role", role);
  await adminPage.click("form:has(#role) button[type=submit]");
  await adminPage.waitForSelector("input[readonly]");
  return (await adminPage.inputValue("input[readonly]")).replace(/^https?:\/\/[^/]+/, base);
}
async function join(url, name, email) {
  const context = await browser.newContext(phone);
  const page = await context.newPage();
  watch(page, name);
  await page.goto(url);
  await page.fill("#name", name);
  await page.fill("#email", email);
  await page.fill("#password", "student-pass-1");
  await page.click("button.btn-primary");
  await page.waitForURL(`${base}/`);
  return { context, page };
}

// ---------- setup: token, course, lecture with slides and audio ----------
const adminContext = await browser.newContext(phone);
const admin = await login(adminContext, adminEmail, adminPassword);
watch(admin, "admin");
await admin.goto(`${base}/admin/tokens`);
await admin.fill("input[name=name]", "e2e");
await admin.click("form:has(input[name=name]) button[type=submit]");
await admin.waitForSelector("input[readonly]");
token = await admin.inputValue("input[readonly]");
const course = hubJson("course", "create", "SIG", "Signals and Sampling");
const lecture = hubJson("lecture", "create", "SIG", "Sampling");
hub("upload", lecture.id, path.join(fixtures, "slides.pdf"), path.join(fixtures, "lecture.mp3"));
hub("wait", lecture.id, "--timeout", "120");

const stamp = Date.now();
const studentInvite = await invite(admin, "STUDENT");
const sara = await join(studentInvite, "سارة", `sara+${stamp}@example.com`);
const omar = await join(studentInvite, "Omar", `omar+${stamp}@example.com`);
const outsider = await join(await invite(admin, "INSTRUCTOR"), "Dr. Other", `other+${stamp}@example.com`);
step("setup: course SIG, lecture with slides and audio, two students and an instructor of no course");

// ---------- discussion: a question with maths, links and a photo ----------
const lectureUrl = `${base}/lectures/${lecture.id}`;
await sara.page.goto(lectureUrl);
const composer = sara.page.locator("#discussion form").first();
const bigPhoto = path.join(work, "huge.jpg");
fs.writeFileSync(bigPhoto, Buffer.concat([jpegBytes, Buffer.alloc(6 * 1024 * 1024)]));
await composer.locator("input[name=image]").setInputFiles(bigPhoto);
assert.match(await composer.locator("[role=alert]").innerText(), /أكبر من 5/, "a photo over 5 MB is refused with a message, before uploading");
await composer.locator("textarea[name=text]").fill("Why is it $2f_{max}$? See 0:05 and p.2");
await composer.locator("input[name=isQuestion]").check();
await composer.locator("input[name=image]").setInputFiles(photo);
await composer.locator("button[type=submit]").click();
const post = sara.page.locator("#discussion [data-post]").first();
await post.waitFor();
assert.ok((await post.locator(".katex").count()) > 0, "maths in the post is rendered");
const imageSrc = await post.locator("img").getAttribute("src");
const imageBytes = await (await sara.context.request.get(`${base}${imageSrc}`)).body();
assert.equal(imageBytes.subarray(0, 2).toString("hex"), "ffd8", "the photo is served as a JPEG");
assert.equal(imageBytes.includes(Buffer.from("GPS-SECRET")), false, "the photo's EXIF (GPS) was removed");
assert.equal(await post.locator("img").evaluate((img) => img.complete && img.naturalWidth), 320, "the photo still displays");
assert.equal((await (await browser.newContext()).request.get(`${base}${imageSrc}`)).status(), 401, "post images need a login");

await post.locator("button:text-is('0:05')").click();
await sara.page.waitForFunction(() => Math.abs((document.querySelector("audio")?.currentTime ?? 0) - 5) < 1);
await post.locator("button:text-is('p.2')").click();
await sara.page.waitForFunction(() => [...document.querySelectorAll("[data-resource] input[type=number]")].some((input) => input.value === "2"), null, { timeout: 20_000 });
await post.scrollIntoViewIfNeeded();
await shot(sara.page, "1-question");
step("a question with maths and a photo: maths rendered, GPS removed from the photo, 0:05 moves the audio, p.2 opens slide 2");

// ---------- unread badge, reply, answer ----------
await omar.page.goto(`${base}/courses/${course.id}`);
assert.equal(await omar.page.locator(`a[href='/lectures/${lecture.id}'] [data-unread]`).getAttribute("data-unread"), "1", "one new post on the lecture card");
await omar.page.goto(lectureUrl);
const omarPost = omar.page.locator("#discussion [data-post]").first();
assert.equal(await omarPost.locator("button:has-text('تعديل')").count(), 0, "others cannot edit Sara's post");
await omarPost.locator("button:has-text('رد')").click();
await omarPost.locator("textarea").fill("Nyquist: sample at **twice** the highest frequency.");
await omarPost.locator("button:has-text('إرسال')").click();
await omarPost.locator("[data-reply]").waitFor();
assert.equal(await omarPost.locator("[data-reply] strong").innerText(), "twice");
await omar.page.goto(`${base}/courses/${course.id}`);
assert.equal(await omar.page.locator(`a[href='/lectures/${lecture.id}'] [data-unread]`).count(), 0, "no badge after reading");

await sara.page.reload();
const saraPost = sara.page.locator("#discussion [data-post]").first();
await saraPost.locator("[data-reply] button:has-text('اختر إجابةً')").click();
await saraPost.locator("[data-answer]").waitFor();
assert.match(await saraPost.innerText(), /تمت الإجابة/);
step("Omar saw an unread badge, replied (bold rendered); Sara marked his reply as the answer");

// ---------- notifications ----------
const second = hubJson("lecture", "create", "SIG", "Quantisation");
const soon = new Date(Date.now() + 5 * 3_600_000);
const riyadh = new Date(soon.getTime() + 3 * 3_600_000).toISOString().slice(0, 16); // Riyadh wall-clock
hub("assignment", "create", "SIG", "HW1", riyadh);
await sara.page.goto(`${base}/`);
const bell = sara.page.locator("header a[href='/notifications']");
assert.equal(await bell.getAttribute("data-bell"), "3", "Sara has a reply, a new lecture and a deadline");
await bell.click();
await sara.page.waitForURL(`${base}/notifications`);
const kinds = await sara.page.locator("[data-notification]").evaluateAll((items) => items.map((item) => item.getAttribute("data-notification")).sort());
assert.deepEqual(kinds, ["DEADLINE", "NEW_LECTURE", "REPLY"]);
assert.match(await sara.page.locator("[data-notification=REPLY]").innerText(), /Omar/);
assert.match(await sara.page.locator("[data-notification=NEW_LECTURE]").innerText(), /SIG · 2\. Quantisation/);
await shot(sara.page, "2-notifications");
await sara.page.locator("[data-notification=REPLY] a").click();
await sara.page.waitForURL(`${base}/lectures/${lecture.id}#discussion`);
assert.equal(await sara.page.locator("header a[href='/notifications']").getAttribute("data-bell"), "0", "opening the list marks them read");
assert.ok(second.id);
step("the bell showed 3: Omar's reply, the new lecture and a deadline within 24 h; opening the list marked them read");

// ---------- moderation: pin by staff only ----------
await outsider.page.goto(lectureUrl);
assert.equal(await outsider.page.locator("#discussion [data-pin]").count(), 0, "an instructor of another course cannot pin");
await admin.goto(lectureUrl);
await admin.locator("#discussion [data-post] [data-pin]").first().click();
await admin.locator("#discussion [data-pinned]").waitFor();
step("an instructor of another course has no pin button; the admin pinned the post");

// ---------- sharing a note ----------
await sara.page.goto(lectureUrl);
await sara.page.locator("audio").evaluate((el) => { el.currentTime = 12; });
await sara.page.locator("[data-resource]:has(audio) button:has-text('أضف ملاحظة')").click();
await sara.page.fill("#notes textarea", "Aliasing example here");
await sara.page.click("#notes form button.btn-primary");
await sara.page.locator("#notes [data-share]").first().click();
await sara.page.locator("#notes [role=status]").waitFor();
await sara.page.locator("#discussion [data-post] [data-anchor='0:12']").waitFor();
step("a note taken at 0:12 was shared to the discussion with its moment");

// ---------- search ----------
hub("pack", "part", lecture.id, "summary", (() => {
  const file = path.join(work, "summary.txt");
  fs.writeFileSync(file, "الإزاحة الزمنية للإشارة وأخذ العينات بمعدل نايكويست.");
  return file;
})());
await sara.page.locator("header a[href='/search']").click();
await sara.page.waitForURL(`${base}/search`);
await sara.page.fill("input[name=q]", "الازاحه");
await sara.page.press("input[name=q]", "Enter");
await sara.page.locator("[data-results=lectures]").waitFor();
assert.match(await sara.page.locator("[data-results=lectures]").innerText(), /Sampling/, "a summary word typed without hamza finds the lecture");
await sara.page.goto(`${base}/search?q=${encodeURIComponent("Nyquist")}`);
assert.match(await sara.page.locator("[data-results=posts]").innerText(), /Nyquist/, "the reply is found");
await sara.page.goto(`${base}/search?q=${encodeURIComponent("Aliasing")}`);
assert.equal(await sara.page.locator("[data-results=notes] li").count(), 1, "Sara finds her own note");
await omar.page.goto(`${base}/search?q=${encodeURIComponent("Aliasing")}`);
assert.equal(await omar.page.locator("[data-results=notes]").count(), 0, "but Omar does not");
await sara.page.goto(`${base}/search?q=${encodeURIComponent('"(NEAR*')}`);
await sara.page.locator("main form[role=search]").waitFor();
await shot(sara.page, "3-search");
step("search found a summary word typed without hamza, a reply, and Sara's own note (not Omar's); odd symbols do no harm");

// ---------- revision mode ----------
const packDir = path.join(work, "pack");
fs.mkdirSync(packDir);
const qs = (tag) => [1, 2, 3].map((i) => ({ question: `${tag} question ${i}?`, options: ["right", "wrong a", "wrong b", "wrong c"], answer: 0, explanation: `Because ${i}.`, difficulty: "easy", source: { page: 1 } }));
const cs = (tag) => [1, 2, 3, 4, 5].map((i) => ({ front: `${tag} term ${i}`, back: `meaning ${i}`, source: { page: 1 } }));
for (const [id, tag] of [[lecture.id, "S"], [second.id, "Q"]]) {
  fs.writeFileSync(path.join(packDir, "objectives.json"), JSON.stringify(["Explain one", "Explain two", "Explain three"]));
  fs.writeFileSync(path.join(packDir, "summary.txt"), "Short summary.");
  fs.writeFileSync(path.join(packDir, "board.html"), "<!doctype html><html><body>board</body></html>");
  fs.writeFileSync(path.join(packDir, "quiz.json"), JSON.stringify(qs(tag)));
  fs.writeFileSync(path.join(packDir, "flashcards.json"), JSON.stringify(cs(tag)));
  hub("pack", "put", id, packDir);
}
await omar.page.goto(`${base}/courses/${course.id}`);
await omar.page.locator("[data-revision]").click();
await omar.page.locator("[data-start]").click();
await omar.page.locator("[data-revision-item]").waitFor();
const shown = { quiz: 0, card: 0 };
let wrongOnPurpose = false;
for (let guard = 0; guard < 40 && (await omar.page.locator("[data-revision-item]").count()) > 0; guard++) {
  const current = omar.page.locator("[data-revision-item]");
  const kind = await current.getAttribute("data-revision-item");
  shown[kind] += 1;
  if (kind === "quiz") {
    const pick = wrongOnPurpose ? 0 : 1;
    wrongOnPurpose = true;
    await current.locator(`[data-option='${pick}']`).click();
    await current.locator("button:has-text('السؤال التالي')").click();
  } else {
    await current.locator("[data-side=front]").click();
    await current.locator("button:has-text('عرفتها')").click();
  }
}
await omar.page.locator("[data-revision-done]").waitFor();
assert.deepEqual(shown, { quiz: 6, card: 10 }, "6 questions and 10 due cards");
const scores = await omar.page.locator("[data-lecture-score]").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-lecture-score")).sort());
assert.equal(scores.length, 2, "both lectures appear in the result");
assert.deepEqual(scores.map((s) => Number(s.split("/")[1])), [3, 3], "three questions from each lecture");
assert.equal(scores.reduce((sum, s) => sum + Number(s.split("/")[0]), 0), 5, "one wrong answer on purpose");
assert.match(await omar.page.locator("[data-revision-done]").innerText(), /أعد الأسئلة التي أخطأت فيها \(1\)/);
await shot(omar.page, "4-revision-done");
await omar.page.goto(`${base}/lectures/${second.id}`);
assert.equal(await omar.page.locator("#flashcards [data-due]").getAttribute("data-due"), "0", "cards answered in revision are no longer due");
assert.doesNotMatch(await omar.page.locator("#quiz").innerText(), /آخر مرة/, "revision answers are not saved as a lecture attempt");
step("revision mixed 6 questions and 10 due cards from two lectures; scores per lecture; cards moved on; no lecture attempt saved");

// ---------- staff paste a board, questions and flashcards ----------
const mc = hubJson("course", "create", "MODERN_CONTROL", "Modern Control");
const mcLecture = hubJson("lecture", "create", "MODERN_CONTROL", "State space");
const lab = fs.readFileSync(path.join(fixtures, "modern-control-lab.html"), "utf8");
await admin.goto(`${base}/manage/lectures/${mcLecture.id}`);
const boardForm = admin.locator("[data-paste=board]");
await boardForm.locator("textarea").fill(lab);
await boardForm.locator("button[type=submit]").click();
await boardForm.locator("[role=status]").waitFor();
const quizBox = admin.locator("details:has([data-paste=quiz])");
await quizBox.locator(":scope > summary").click();
await quizBox.locator("textarea").fill("[{ question: 'missing quotes' ");
await quizBox.locator("button[type=submit]").click();
assert.match(await quizBox.locator("[role=alert]").innerText(), /quiz: this is not valid JSON/, "a malformed paste is refused with the reason");
const cardsBox = admin.locator("details:has([data-paste=flashcards])");
await cardsBox.locator(":scope > summary").click();
const cards = [1, 2, 3, 4, 5].map((i) => ({ front: `مخزن طاقة ${i}`, back: `متغير حالة ${i}`, source: { page: 1 } }));
await cardsBox.locator("textarea").fill(JSON.stringify({ flashcards: cards }));
await cardsBox.locator("button[type=submit]").click();
await cardsBox.locator("[role=status]").waitFor();
await admin.reload();
assert.equal(await admin.locator("[data-pack-status]").getAttribute("data-pack-status"), "NONE", "pasting does not mark the lecture as waiting for Claude");
assert.equal(await admin.locator("details:has([data-paste=board]) .badge").count(), 1, "the board shows as added");

await sara.page.goto(`${base}/lectures/${mcLecture.id}`);
await sara.page.locator("#board button.btn-primary").click();
const labFrame = sara.page.frameLocator("#board iframe");
await labFrame.locator("h1").waitFor();
assert.match(await labFrame.locator("h1").innerText(), /مختبر نظرية التحكم الحديث/);
await labFrame.locator("button.tab-btn", { hasText: "محاكي الأنظمة" }).click();
assert.match(await labFrame.locator("#eigMod2").innerText(), /λ/, "module 2 computes the eigenvalues");
await labFrame.locator("button.tab-btn", { hasText: "صائد مخازن الطاقة" }).click();
assert.equal(await labFrame.locator("#energyCol .game-item").count(), 6, "the matching game is set up");
await labFrame.locator("button", { hasText: "n = 2" }).click();
assert.match(await labFrame.locator("#orderFeedback").innerText(), /إجابة صحيحة/);
await labFrame.locator("button.tab-btn", { hasText: "القيم الذاتية" }).click();
assert.match(await labFrame.locator("#sylText").innerText(), /Δ₁ = 2\.00/, "module 4 runs");
await sara.page.locator("#board iframe").scrollIntoViewIfNeeded();
await shot(sara.page, "6-pasted-lab");
assert.equal(await sara.page.locator("#flashcards [data-due]").getAttribute("data-due"), "5", "the pasted flashcards are there");

// shortcuts above the recording lead to each part of the study pack
const shortcutLinks = await sara.page.locator("[data-pack-shortcuts] a").evaluateAll((links) => links.map((a) => a.getAttribute("href")));
assert.deepEqual(shortcutLinks, ["#board", "#flashcards"], "a shortcut for each part that exists");
await sara.page.locator("[data-pack-shortcuts] a[href='#flashcards']").click();
await sara.page.waitForFunction(() => {
  const top = document.querySelector("#flashcards").getBoundingClientRect().top;
  return location.hash === "#flashcards" && top >= 0 && top < innerHeight; // on screen (it may be too near the end to reach the top)
});

// staff delete one part: it disappears for students, the lecture and the rest stay
await admin.goto(`${base}/manage/lectures/${mcLecture.id}`);
const cardsPart = admin.locator("details:has([data-paste=flashcards])");
await cardsPart.locator(":scope > summary").click();
await cardsPart.locator("[data-delete-part=flashcards]").click();
await cardsPart.locator("[role=status]").waitFor();
assert.equal(await admin.locator("[data-delete-lecture]").count(), 1, "the lecture is still there");
assert.match(await admin.locator("[data-delete-lecture] button").innerText(), /حذف المحاضرة/, "deleting the whole lecture is labelled as such");
await sara.page.reload();
assert.equal(await sara.page.locator("#flashcards").count(), 0, "the deleted flashcards are gone for students");
assert.equal(await sara.page.locator("#board").count(), 1, "the board is still there");
assert.deepEqual(await sara.page.locator("[data-pack-shortcuts] a").evaluateAll((links) => links.map((a) => a.getAttribute("href"))), ["#board"]);

// Home: courses above "new this week"; the course page heads its lecture list with the course
await sara.page.goto(`${base}/`);
const headings = await sara.page.locator("main h2").allInnerTexts();
assert.ok(headings.findIndex((h) => /المقررات|مقرراتي/.test(h)) < headings.findIndex((h) => /جديد هذا الأسبوع/.test(h)), `courses come before new this week: ${headings.join(" | ")}`);
await sara.page.goto(`${base}/courses/${mc.id}`);
assert.match(await sara.page.locator("main .field").first().innerText(), /MODERN_CONTROL/);
assert.match(await sara.page.locator(`li a[href='/lectures/${mcLecture.id}']`).innerText(), /1\s+State space/, "the row has the lecture's number and title");
await shot(sara.page, "7-course-list");
assert.ok(mc.id);
step("staff pasted the Modern Control lab and 5 flashcards (a malformed quiz was refused); the lab works for a student; shortcuts lead to each part; deleting the flashcards removes only them; Home and course list re-arranged");

// ---------- theme and install ----------
await sara.page.goto(`${base}/settings`);
await sara.page.locator("[data-theme-choice=dark]").click();
await sara.page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
const background = await sara.page.evaluate(() => getComputedStyle(document.body).backgroundColor);
assert.equal(background, "rgb(19, 18, 29)", "the dark colours apply");
await sara.page.goto(`${base}/`);
assert.equal(await sara.page.getAttribute("html", "data-theme"), "dark", "the choice is kept on the next page (set on the server, no flash)");
const laptop = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: "light" });
const laptopPage = await laptop.newPage();
await laptopPage.goto(`${base}/login`);
await laptopPage.fill("#email", `sara+${stamp}@example.com`);
await laptopPage.fill("#password", "student-pass-1");
await laptopPage.click("button.btn-primary");
await laptopPage.waitForURL(`${base}/`);
assert.equal(await laptopPage.getAttribute("html", "data-theme"), "dark", "the theme follows the account to another device");
await shot(sara.page, "5-dark");

const anon = await browser.newContext();
const manifest = await anon.request.get(`${base}/manifest.webmanifest`);
assert.equal(manifest.status(), 200, "the manifest is public (needed to install)");
const app = await manifest.json();
assert.equal(app.display, "standalone");
assert.ok(app.icons.some((icon) => icon.sizes === "512x512" && icon.purpose === "maskable"));
assert.equal((await anon.request.get(`${base}/icons/icon-192.png`)).headers()["content-type"], "image/png");
assert.equal(await sara.page.locator("link[rel=manifest]").getAttribute("href"), "/manifest.webmanifest");
await sara.page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
const cached = await sara.page.evaluate(async () => (await caches.keys()).length);
assert.equal(cached, 0, "nothing is cached on the device");
step("dark theme applies at once and follows the account; manifest, icons and service worker make it installable; nothing is cached");

await browser.close();
fs.rmSync(work, { recursive: true, force: true });
assert.deepEqual(problems, [], "no JavaScript errors in the pages");
console.log("\nPhase 4 end-to-end check passed.");
