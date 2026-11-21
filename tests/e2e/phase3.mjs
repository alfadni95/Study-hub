// End-to-end check of Phase 3 (SPEC §6 and §11) against a running, freshly seeded server:
// an API token made in the admin screen drives tools/hub (course, lecture, upload, PDF, pack),
// an invalid pack is rejected with a readable reason, then a student uses the published pack on a
// phone: overview, sandboxed board, quiz scored on the server, flashcards, "see slide", a report.
//
//   BASE_URL=http://localhost:3000 ADMIN_EMAIL=… ADMIN_PASSWORD=… node tests/e2e/phase3.mjs [screenshot-dir]
//
// Uses the Playwright that is installed on the machine (not a project dependency).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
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
const work = fs.mkdtempSync(path.join(os.tmpdir(), "phase3-"));
const itemId = (text) => createHash("sha1").update(text.trim().toLowerCase()).digest("hex").slice(0, 12);

// ---------- the study pack used below (slides.pdf has 5 pages) ----------
const quiz = [
  { question: "What is the minimum sampling rate for a signal limited to 4 kHz?", options: ["4 kHz", "8 kHz", "2 kHz", "16 kHz"], answer: 1, explanation: "Nyquist: sample at least twice the highest frequency, 2 × 4 = 8 kHz.", difficulty: "easy", source: { page: 2 } },
  { question: "What happens when a signal is sampled below its Nyquist rate?", options: ["Aliasing", "Quantisation", "Clipping", "Nothing"], answer: 0, explanation: "High frequencies fold back and appear as lower ones: aliasing.", difficulty: "medium", source: { page: 3 } },
  { question: "Which filter is placed before the sampler to prevent aliasing?", options: ["High-pass", "Low-pass", "Notch", "All-pass"], answer: 1, explanation: "An anti-aliasing low-pass filter removes content above half the sampling rate.", difficulty: "hard", source: { page: 4 } },
];
const flashcards = [
  { front: "Nyquist rate", back: "Twice the highest frequency in the signal", source: { page: 2 } },
  { front: "Aliasing", back: "High frequencies appearing as lower ones after sampling too slowly", source: { page: 3 } },
  { front: "Anti-aliasing filter", back: "A low-pass filter before the sampler", source: { page: 4 } },
  { front: "Sampling period", back: "$T_s = 1/f_s$", source: { page: 1 } },
  { front: "Reconstruction", back: "Rebuilding the continuous signal with an ideal low-pass filter", source: { page: 5 } },
];
const board = `<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>Sampling</title></head><body>
<h1>Sampling</h1><a id="jump" href="#end">to the end</a> <label>f<sub>s</sub> <input id="fs" type="range" min="1" max="20" value="8"></label> <output id="out">8 kHz</output>
<p id="probe">…</p>
<div style="height:2500px"></div><p id="end">the end</p>
<script>
  const fsInput = document.getElementById("fs");
  fsInput.addEventListener("input", () => { document.getElementById("out").textContent = fsInput.value + " kHz" + (fsInput.value < 8 ? " (aliasing)" : ""); });
  let reach;
  try { reach = "reached the site: " + window.parent.document.title; } catch { reach = "isolated"; }
  document.getElementById("probe").textContent = reach + " / origin " + window.origin;
</script></body></html>`;
const pack = {
  objectives: ["State the sampling theorem", "Explain aliasing with an example", "Choose an anti-aliasing filter"],
  summary: "A band-limited signal can be rebuilt from its samples when it is sampled at least twice as fast as its highest frequency. Sampling slower causes aliasing, so a low-pass filter is placed before the sampler.",
  board,
  quiz,
  flashcards,
};
function writePack(folder, parts) {
  fs.mkdirSync(folder, { recursive: true });
  if (parts.objectives) fs.writeFileSync(path.join(folder, "objectives.json"), JSON.stringify(parts.objectives));
  if (parts.summary) fs.writeFileSync(path.join(folder, "summary.txt"), parts.summary);
  if (parts.board) fs.writeFileSync(path.join(folder, "board.html"), parts.board);
  if (parts.quiz) fs.writeFileSync(path.join(folder, "quiz.json"), JSON.stringify(parts.quiz));
  if (parts.flashcards) fs.writeFileSync(path.join(folder, "flashcards.json"), JSON.stringify(parts.flashcards));
  return folder;
}

// ---------- tools/hub ----------
let token = "";
function hubRun(args, env = {}) {
  const result = spawnSync(process.execPath, [path.join(root, "tools/hub"), ...args], {
    cwd: work, encoding: "utf8", env: { ...process.env, HUB_URL: base, HUB_API_TOKEN: token, ...env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}
function hub(...args) {
  const result = hubRun(args);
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

// ---------- admin: create a token in the admin screen ----------
const adminContext = await browser.newContext(phone);
const admin = await login(adminContext, adminEmail, adminPassword);
watch(admin, "admin");
await admin.goto(`${base}/admin/tokens`);
await admin.fill("input[name=name]", "e2e laptop");
await admin.click("form:has(input[name=name]) button[type=submit]");
await admin.waitForSelector("input[readonly]");
token = await admin.inputValue("input[readonly]");
assert.match(token, /^shk_/, "the token starts with shk_");
await admin.reload();
assert.equal(await admin.locator("input[readonly]").count(), 0, "the token is shown only once");
assert.match(await admin.locator("main").innerText(), /e2e laptop/);

assert.match(hubRun(["courses"], { HUB_API_TOKEN: "" }).stderr, /HUB_API_TOKEN is not set/);
const wrong = hubRun(["courses"], { HUB_API_TOKEN: "shk_not-a-real-token" });
assert.notEqual(wrong.status, 0, "a wrong token is refused");
assert.equal((await (await browser.newContext()).request.get(`${base}/api/admin/v1/courses`)).status(), 401, "the admin API needs a token");
step("admin created an API token in the admin screen (shown once); hub refuses a missing or wrong token");

// ---------- hub: course, lecture, upload, PDF ----------
const course = hubJson("course", "create", "SIG", "Signals and Sampling");
assert.match(hub("courses"), /^SIG\s+Signals and Sampling\s+0 lectures/m);
const lecture = hubJson("lecture", "create", "SIG", "Sampling", "--pack");
assert.equal(lecture.number, 1);
const lectureId = lecture.id;
assert.match(hub("upload", lectureId, path.join(fixtures, "slides.pdf")), /uploaded slides\.pdf/);
hub("wait", lectureId, "--timeout", "120");
const pending = hub("pending");
assert.match(pending, new RegExp(`SIG\\s+L1\\s+Sampling\\s+slides: ready\\s+${lectureId}`), `hub pending lists the lecture:\n${pending}`);
hub("pdf", lectureId, "-o", "slides.pdf");
assert.equal(fs.readFileSync(path.join(work, "slides.pdf")).subarray(0, 5).toString(), "%PDF-", "hub pdf saves the lecture's PDF");
const documentId = hubJson("lecture", "show", lectureId).resources.find((r) => r.kind === "DOCUMENT").id;
step(`hub created course SIG and lecture 1 (pack pending), uploaded slides.pdf, listed it as pending and downloaded its PDF`);

// ---------- an invalid pack is rejected with a readable reason ----------
const longSummary = Array.from({ length: 93 }, (_, i) => `word${i + 1}`).join(" ");
const bad = hubRun(["pack", "put", lectureId, writePack(path.join(work, "bad"), { ...pack, summary: longSummary, quiz: [{ ...quiz[0], answer: 4 }, quiz[1], quiz[2]] })]);
assert.equal(bad.status, 2, "a rejected pack ends hub with exit code 2");
assert.match(bad.stderr, /The study pack was rejected:/);
assert.match(bad.stderr, /- summary: must be at most 80 words \(it has 93\)/);
assert.match(bad.stderr, /- quiz\[1\]\.answer: must be a whole number from 0 to 3 \(got 4\)/);
const shown = hub("lecture", "show", lectureId);
assert.match(shown, /pack: FAILED/);
assert.match(shown, /pack problems:\n {2}summary: must be at most 80 words/);
await admin.goto(`${base}/manage/lectures/${lectureId}`);
assert.match(await admin.locator("main").innerText(), /حزمة المذاكرة: مرفوضة/, "the admin sees the pack was rejected");
step("an invalid pack was refused with readable reasons (summary has 93 words; quiz[1] answer 4) and the lecture shows it as rejected");

// ---------- a valid pack is published ----------
const good = writePack(path.join(work, "good"), pack);
assert.match(hub("pack", "put", lectureId, good, "--dry-run"), /The pack is valid \(nothing was changed\)/);
assert.match(hub("lecture", "show", lectureId), /pack: FAILED/, "a dry run changes nothing");
assert.match(hub("pack", "put", lectureId, good), /Published\. Pack status: READY/);
assert.doesNotMatch(hub("pending"), new RegExp(lectureId), "a published lecture is no longer pending");
hub("pack", "get", lectureId, "-o", "fetched");
assert.equal(fs.readFileSync(path.join(work, "fetched/summary.txt"), "utf8"), pack.summary);
assert.equal(JSON.parse(fs.readFileSync(path.join(work, "fetched/quiz.json"), "utf8")).length, 3);
await admin.reload();
assert.match(await admin.locator("main").innerText(), /حزمة المذاكرة: منشورة/);
step("the valid pack passed a dry run, was published (status READY, no longer pending) and reads back with hub pack get");

// a hidden lecture with a pack: its board is refused to students
const hidden = hubJson("lecture", "create", "SIG", "Quantisation", "--draft");
hub("pack", "put", hidden.id, good);

// ---------- student on a phone ----------
await admin.goto(`${base}/admin/invites`);
await admin.click("button.btn-primary");
await admin.waitForSelector("input[readonly]");
const inviteUrl = (await admin.inputValue("input[readonly]")).replace(/^https?:\/\/[^/]+/, base);
const studentContext = await browser.newContext(phone);
const student = await studentContext.newPage();
watch(student, "student");
await student.goto(inviteUrl);
await student.fill("#name", "سارة");
await student.fill("#email", `sara+${Date.now()}@example.com`);
await student.fill("#password", "student-pass-1");
await student.click("button.btn-primary");
await student.waitForURL(`${base}/`);

const boardUrl = `${base}/api/packs/${lectureId}/board`;
assert.equal((await (await browser.newContext()).request.get(boardUrl)).status(), 401, "the board needs a login");
const direct = await studentContext.request.get(boardUrl);
assert.equal(direct.status(), 200);
assert.equal(direct.headers()["content-security-policy"], "sandbox allow-scripts allow-popups", "opened directly, the board is still sandboxed");
assert.equal(direct.headers()["x-content-type-options"], "nosniff");
assert.equal((await studentContext.request.get(`${base}/api/packs/${hidden.id}/board`)).status(), 404, "a hidden lecture's board is refused to students");
assert.equal((await adminContext.request.get(`${base}/api/packs/${hidden.id}/board`)).status(), 200, "staff can still see it");
step("board address: login required, sandbox header when opened directly, hidden lecture refused to students");

// overview
await student.goto(`${base}/lectures/${lectureId}`);
await student.waitForSelector("#pack-overview");
assert.equal(await student.locator("#pack-overview li").count(), 3, "three objectives");
assert.equal((await student.locator("[data-summary]").innerText()).trim(), pack.summary);
assert.ok((await student.locator("[data-ai-label]").count()) >= 4, "overview, board, quiz and flashcards carry the AI-generated mark");
assert.equal(await student.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, "no sideways scroll");
await shot(student, "1-overview");
step("student sees the objectives, the summary and the “AI-generated” mark on each part");

// board in a sandboxed iframe
await student.locator("#board button:has-text('افتح اللوحة')").click();
const frameElement = student.locator("#board iframe");
await frameElement.waitFor();
assert.equal(await frameElement.getAttribute("sandbox"), "allow-scripts allow-popups", "never allow-same-origin");
const frame = student.frameLocator("#board iframe");
assert.equal(await frame.locator("#probe").innerText(), "isolated / origin null", "the board cannot reach the site and has an opaque origin");
await frame.locator("#fs").fill("5");
assert.equal(await frame.locator("#out").innerText(), "5 kHz (aliasing)", "the board's own script runs (slider)");
// a "#section" link must scroll inside the board (srcdoc resolves it against the lecture page's address)
const boardFrame = await (await frameElement.elementHandle()).contentFrame();
await frame.locator("#jump").click();
await boardFrame.waitForFunction(() => window.scrollY > 1000, null, { timeout: 5000 });
assert.equal(await frame.locator("#probe").innerText(), "isolated / origin null", "the board is still there after following an in-page link");
await boardFrame.evaluate(() => window.scrollTo(0, 0));
await frameElement.scrollIntoViewIfNeeded();
await shot(student, "2-board");
step("the board opens in an isolated iframe: its slider and in-page links work, but it cannot reach the page (origin null)");

// quiz: right, wrong, right
const quizSection = student.locator("#quiz");
await quizSection.locator("button:has-text('ابدأ (3)')").click();
const choices = [1, 2, 1]; // the second answer is wrong
for (const [index, choice] of choices.entries()) {
  await quizSection.locator(`[data-question='${itemId(quiz[index].question)}']`).waitFor();
  assert.match(await quizSection.innerText(), new RegExp(`السؤال ${index + 1} من 3`));
  await quizSection.locator(`[data-option='${choice}']`).click();
  const verdict = quizSection.locator("[role=status]");
  assert.match(await verdict.innerText(), choice === quiz[index].answer ? /إجابة صحيحة/ : /ليست صحيحة/);
  assert.match(await verdict.innerText(), new RegExp(quiz[index].explanation.slice(0, 20)));
  if (index === 1) {
    await shot(student, "3-quiz-wrong");
    // "See slide 3" opens the slides at page 3
    await quizSection.locator("button:has-text('انظر الشريحة 3')").click();
    const pageInput = student.locator(`[data-resource='${documentId}'] input[type=number]`);
    await pageInput.waitFor({ timeout: 20_000 });
    await student.waitForFunction((id) => document.querySelector(`[data-resource="${id}"] input[type=number]`)?.value === "3", documentId, { timeout: 20_000 });
    step("“See slide 3” under a quiz question opened the lecture's slides at page 3");
    // report the question
    await quizSection.locator("button:has-text('أبلغ عن خطأ')").click();
    await quizSection.locator("textarea").fill("The explanation should mention folding frequency.");
    await quizSection.locator("button:has-text('إرسال')").click();
    await quizSection.locator("text=شكرًا، تم إرسال البلاغ.").waitFor();
  }
  await quizSection.locator(index === 2 ? "button:has-text('إنهاء')" : "button:has-text('السؤال التالي')").click();
}
await quizSection.locator("[data-quiz-result='2/3']").waitFor();
assert.match(await quizSection.innerText(), /نتيجتك 2 من 3/);
assert.match(await quizSection.innerText(), /أعد الأسئلة التي أخطأت فيها \(1\)/);
// retrying the wrong one is counted on the page but not saved as an attempt
await quizSection.locator("button:has-text('أعد الأسئلة التي أخطأت فيها')").click();
await quizSection.locator(`[data-question='${itemId(quiz[1].question)}'] [data-option='0']`).click();
await quizSection.locator("button:has-text('إنهاء')").click();
await quizSection.locator("[data-quiz-result='1/1']").waitFor();
await student.reload();
assert.match(await student.locator("#quiz").innerText(), /آخر مرة: 2 من 3/, "the full attempt was saved on the server; the retry was not");
step("quiz: one question at a time with explanations; score 2/3 saved on the server; “retry the 1 I got wrong” offered; report sent");

// flashcards: all 5 are due; one “again”, then all “got it”
const cardsSection = student.locator("#flashcards");
assert.equal(await cardsSection.locator("[data-due]").getAttribute("data-due"), "5");
await cardsSection.locator("button:has-text('ابدأ')").click();
let answered = 0;
let again = false;
while ((await cardsSection.locator("[data-card]").count()) > 0) {
  const card = cardsSection.locator("[data-card]");
  await card.locator("[data-side=front]").click();
  await card.locator("[data-side=back]").waitFor();
  if (answered === 0) await shot(student, "4-flashcard");
  if (!again) {
    again = true;
    await cardsSection.locator("button:has-text('مرة أخرى')").click();
  } else await cardsSection.locator("button:has-text('عرفتها')").click();
  answered += 1;
  assert.ok(answered < 10, "the flashcard session ends");
}
assert.equal(answered, 6, "the card marked “again” came back once more in the same session");
assert.match(await cardsSection.innerText(), /لا بطاقات مستحقة الآن/);
await student.reload();
assert.equal(await student.locator("#flashcards [data-due]").getAttribute("data-due"), "0", "the server moved every card to a later box");
step("flashcards: tap to flip, “again” brings the card back, and after the session no card is due (saved on the server)");

// re-generating the flashcards keeps progress on the cards whose text did not change
const changed = flashcards.map((card, i) => (i === 4 ? { ...card, front: "Ideal reconstruction" } : card));
assert.match(hub("pack", "part", lectureId, "flashcards", writePack(path.join(work, "cards"), { flashcards: changed }) + "/flashcards.json"), /Published/);
await student.reload();
assert.equal(await student.locator("#flashcards [data-due]").getAttribute("data-due"), "1", "only the changed card is new");
step("after re-generating the flashcards with one card changed, only that card is due again");

// ---------- staff: the report ----------
assert.equal((await student.goto(`${base}/manage/reports`)).status(), 404, "students cannot see the report list");
await admin.goto(`${base}/manage/reports`);
const reportItem = admin.locator("[data-report]");
assert.equal(await reportItem.count(), 1);
assert.match(await reportItem.innerText(), /folding frequency/);
assert.match(await reportItem.innerText(), /What happens when a signal is sampled below/, "the report keeps the question it is about");
await shot(admin, "5-reports");
const reports = hub("reports");
assert.match(reports, new RegExp(`\\[OPEN\\] SIG L1 QUIZ ${itemId(quiz[1].question)}`));
assert.match(reports, /says: {2}The explanation should mention folding frequency\./);
const reportId = reports.split(/\s+/)[0];
assert.match(hub("report", "resolve", reportId, "resolved", "Explanation", "improved"), /marked resolved/);
assert.equal(hub("reports").trim(), "No reports.");
assert.match(hub("reports", "--status", "RESOLVED"), /\[RESOLVED\]/);
await admin.reload();
assert.equal(await admin.locator("[data-report]").count(), 0);
step("the report appears for staff (screen and hub reports) with the question it is about, and hub resolves it");

// ---------- token revoked ----------
await admin.goto(`${base}/admin/tokens`);
await admin.locator("li:has-text('e2e laptop') button").click();
await admin.locator("li:has-text('e2e laptop') p:text-is('ملغى')").waitFor();
const afterRevoke = hubRun(["courses"]);
assert.notEqual(afterRevoke.status, 0, "a revoked token stops working");
step("after revoking the token in the admin screen, hub is refused");

await browser.close();
fs.rmSync(work, { recursive: true, force: true });
assert.deepEqual(problems, [], "no JavaScript errors in the pages");
console.log(`\nPhase 3 end-to-end check passed (course ${course.code}).`);
