// End-to-end check of the detailed explanation («الشرح المفصّل») against a running, freshly seeded
// server: its maths rendered by tools/render-math.mjs, sent with tools/hub, opened by a student next
// to the general summary, reported, then deleted from the lecture's management page.
//
//   BASE_URL=http://localhost:3000 ADMIN_EMAIL=… ADMIN_PASSWORD=… node tests/e2e/explainer.mjs [screenshot-dir]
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
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: shots ? 2 : 1 };
if (shots) fs.mkdirSync(shots, { recursive: true });
const step = (text) => console.log(`✓ ${text}`);
const work = fs.mkdtempSync(path.join(os.tmpdir(), "explainer-"));

let token = "";
function run(script, ...args) {
  const result = spawnSync(process.execPath, [path.join(root, script), ...args], { cwd: work, encoding: "utf8", env: { ...process.env, HUB_URL: base, HUB_API_TOKEN: token } });
  assert.equal(result.status, 0, `${script} ${args.join(" ")} failed:\n${result.stderr}${result.stdout}`);
  return result.stdout;
}
const hub = (...args) => run("tools/hub", ...args);

const SOURCE = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body>
<h1 id="top">الحساسات المغناطيسية</h1>
<p>المحاثة تقل كلما اتسعت الفجوة: $L=\\frac{L_0}{1+\\alpha d}$</p>
<p>$$\\boxed{E=b\\,m\\,\\omega_r\\sin(m\\omega_r t)}$$</p>
<details id="question"><summary>لماذا تقل المحاثة؟</summary><p id="answer">لأن الممانعة المغناطيسية تزيد.</p></details>
<input id="gap" type="range" min="0" max="10" value="0" dir="ltr"><output id="value" dir="ltr">19.0 mH</output>
<script>document.getElementById("gap").oninput = (e) => { document.getElementById("value").textContent = (19 / (1 + 0.15 * e.target.value)).toFixed(1) + " mH"; };</script>
</body></html>`;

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

// ---------- admin: a lecture with a general summary; the explanation sent by tools/hub ----------
const adminContext = await browser.newContext(phone);
const admin = await login(adminContext, adminEmail, adminPassword);
watch(admin, "admin");
await admin.goto(`${base}/admin/tokens`);
await admin.fill("input[name=name]", "e2e explainer");
await admin.click("form:has(input[name=name]) button[type=submit]");
await admin.waitForSelector("input[readonly]");
token = await admin.inputValue("input[readonly]");
hub("course", "create", "IMS", "Measurement Systems");
const lecture = JSON.parse(hub("lecture", "create", "IMS", "Sensing Elements", "--json"));
fs.writeFileSync(path.join(work, "general-summary.md"), "## Inductive sensors\n- $L = L_0/(1+\\alpha d)$");
hub("pack", "part", lecture.id, "generalSummary", "general-summary.md");
fs.writeFileSync(path.join(work, "explainer.src.html"), SOURCE);
assert.match(run("tools/render-math.mjs", "explainer.src.html", "explainer.html"), /1 inline and 1 display formulas/);
hub("pack", "part", lecture.id, "explainer", "explainer.html", "--dry-run");
hub("pack", "part", lecture.id, "explainer", "explainer.html");
hub("pack", "get", lecture.id, "-o", "saved");
assert.equal(fs.readFileSync(path.join(work, "saved/explainer.html"), "utf8"), fs.readFileSync(path.join(work, "explainer.html"), "utf8"));
run("tools/render-math.mjs", "--source", "saved/explainer.html", "back.html");
assert.equal(fs.readFileSync(path.join(work, "back.html"), "utf8"), SOURCE);
step("tools/hub sent the explanation rendered by tools/render-math.mjs; pack get saves it and --source gives back its LaTeX");

await admin.goto(`${base}/admin/invites`);
await admin.click("button.btn-primary");
await admin.waitForSelector("input[readonly]");
const invite = (await admin.inputValue("input[readonly]")).replace(/^https?:\/\/[^/]+/, base);

// ---------- student ----------
const studentContext = await browser.newContext(phone);
const student = await studentContext.newPage();
watch(student, "student");
await student.goto(invite);
await student.fill("#name", "Explainer Student");
await student.fill("#email", "explainer-student@example.com");
await student.fill("#password", "student-pass-1");
await student.click("button.btn-primary");
await student.waitForURL(`${base}/`);
await student.goto(`${base}/lectures/${lecture.id}`);

assert.match(await student.locator("[data-pack-shortcuts]").innerText(), /ملخص عام[\s\S]*الشرح المفصّل/);
assert.equal(await student.locator("#general-summary").count(), 1, "the general summary stays");
const order = await student.evaluate(() => [...document.querySelectorAll("main section[id]")].map((s) => s.id));
assert.equal(order.indexOf("explainer"), order.indexOf("general-summary") + 1, `the explanation follows the general summary (${order.join(", ")})`);
step("the explanation has its own ✦ shortcut and section right after the general summary, which stays");

await student.locator("#explainer button.btn-primary").click();
await student.locator('#explainer iframe[sandbox="allow-scripts allow-popups"]').waitFor();
const frame = student.frameLocator("#explainer iframe");
await frame.locator("#top").waitFor();
assert.equal(await frame.locator(".math .katex").count(), 2, "both formulas are rendered");
assert.equal(await frame.locator(".math-display .boxed, .math-display .fbox").count() > 0, true, "the boxed result");
assert.equal(await frame.locator("text=\\frac").count(), 0, "no raw LaTeX");
const mathFont = await frame.locator(".math .katex .mathnormal").first().evaluate((el) => getComputedStyle(el).fontFamily);
assert.match(mathFont, /KaTeX_Math/);
assert.equal(await frame.locator(".math").first().getAttribute("dir"), "ltr");
await frame.locator("#question summary").click();
await frame.locator("#answer").waitFor();
await frame.locator("#gap").fill("10");
assert.equal(await frame.locator("#value").innerText(), "7.6 mH");
const wide = await frame.locator("body").evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
assert.equal(wide, false, "no horizontal scrolling at phone width");
if (shots) await student.locator("#explainer").screenshot({ path: path.join(shots, "1-explainer.png") });
step("«افتح الشرح» opens it sandboxed: KaTeX maths left-to-right with its fonts, questions open, the slider works");

await student.locator("#explainer button:has-text('أبلغ عن خطأ')").click();
await student.fill("#explainer textarea", "The second formula is missing a bracket");
await student.locator("#explainer form button[type=submit]").click();
await student.locator("#explainer [role=status]").waitFor();
await admin.goto(`${base}/manage/reports`);
assert.match(await admin.locator("main").innerText(), /الشرح المفصّل[\s\S]*The second formula is missing a bracket/);
step("a report on the explanation reaches the staff, labelled «الشرح المفصّل»");

// ---------- staff delete it from the management page ----------
await admin.goto(`${base}/manage/lectures/${lecture.id}`);
const box = admin.locator("details:has([data-paste=explainer])");
await box.locator("summary").click();
assert.match(await box.locator("summary").innerText(), /الشرح المفصّل \(HTML\)/);
await box.locator("[data-delete-part=explainer]").click();
await box.locator("[role=status]").waitFor();
await student.reload();
await student.waitForSelector("#general-summary");
assert.equal(await student.locator("#explainer").count(), 0);
assert.equal(await student.locator('[data-pack-shortcuts] a[href="#explainer"]').count(), 0);
step("after staff delete it, its card and shortcut disappear; the general summary stays");

assert.deepEqual(problems, [], `page errors: ${problems.join("; ")}`);
await browser.close();
console.log("explainer e2e: all passed");
