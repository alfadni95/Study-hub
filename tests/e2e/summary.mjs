// End-to-end check of the bilingual overview and the general summary
// (docs/superpowers/specs/2026-12-13-bilingual-overview-general-summary-design.md) against a running,
// freshly seeded server:
//
//   BASE_URL=http://localhost:3000 ADMIN_EMAIL=… ADMIN_PASSWORD=… node tests/e2e/summary.mjs [screenshot-dir]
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
const work = fs.mkdtempSync(path.join(os.tmpdir(), "summary-"));

let token = "";
function hub(...args) {
  const result = spawnSync(process.execPath, [path.join(root, "tools/hub"), ...args], { cwd: work, encoding: "utf8", env: { ...process.env, HUB_URL: base, HUB_API_TOKEN: token } });
  assert.equal(result.status, 0, `hub ${args.join(" ")} failed:\n${result.stderr}${result.stdout}`);
  return result.stdout;
}

const SHEET = [
  "## Signals",
  "- A signal carries the measured quantity <img src=x onerror=alert(1)>",
  "- $SNR = 10\\log_{10}(P_s/P_n)$",
  "## Remember",
  "Noise adds power.",
].join("\n");
const TRANSLATION = {
  lang: "ar",
  objectives: ["شرح دور المستشعر", "حساب نسبة الإشارة إلى الضوضاء SNR", "مقارنة مصادر الضوضاء"],
  summary: "يربط نظام القياس العملية بالمراقب عبر المستشعر ومعالجة الإشارة.",
  generalSummary: "## الإشارات\n- الإشارة تحمل الكمية المقاسة\n## تذكّر\nالضوضاء تضيف قدرة.",
};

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
const visible = (page, selector) => page.locator(selector).isVisible();
/** Waits (up to 15 s) for a version to show: the switch is client code, so it can lag behind the first paint. */
const shown = async (page, selector) => {
  await page.locator(selector).waitFor({ state: "visible", timeout: 15_000 });
  return true;
};

// ---------- admin: a lecture whose overview, general summary and translation come from tools/hub ----------
const adminContext = await browser.newContext(phone);
const admin = await login(adminContext, adminEmail, adminPassword);
watch(admin, "admin");
await admin.goto(`${base}/admin/tokens`);
await admin.fill("input[name=name]", "e2e summary");
await admin.click("form:has(input[name=name]) button[type=submit]");
await admin.waitForSelector("input[readonly]");
token = await admin.inputValue("input[readonly]");
hub("course", "create", "IMS", "Measurement Systems");
const lecture = JSON.parse(hub("lecture", "create", "IMS", "Signals and Noise", "--json"));
const write = (name, text) => fs.writeFileSync(path.join(work, name), text);
write("objectives.json", JSON.stringify(["Explain the sensor's role", "Compute the signal-to-noise ratio", "Compare noise sources"]));
write("summary.txt", "A measurement system links a process to an observer through sensing and signal processing.");
write("general-summary.md", SHEET);
write("translation.json", JSON.stringify(TRANSLATION));
hub("pack", "part", lecture.id, "objectives", "objectives.json");
hub("pack", "part", lecture.id, "summary", "summary.txt");
assert.match(hub("pack", "part", lecture.id, "generalSummary", "general-summary.md", "--dry-run"), /ok|valid|would/i);
hub("pack", "part", lecture.id, "generalSummary", "general-summary.md");
hub("pack", "part", lecture.id, "translation", "translation.json");
const saved = path.join(work, "saved");
hub("pack", "get", lecture.id, "-o", saved);
assert.equal(fs.readFileSync(path.join(saved, "general-summary.md"), "utf8"), SHEET);
assert.deepEqual(JSON.parse(fs.readFileSync(path.join(saved, "translation.json"), "utf8")), TRANSLATION);
step("tools/hub sent the general summary and the translation, and pack get -o saved them back");

await admin.goto(`${base}/admin/invites`);
await admin.click("button.btn-primary");
await admin.waitForSelector("input[readonly]");
const invite = (await admin.inputValue("input[readonly]")).replace(/^https?:\/\/[^/]+/, base);

// ---------- student (site in Arabic) ----------
const studentContext = await browser.newContext(phone);
const student = await studentContext.newPage();
watch(student, "student");
await student.goto(invite);
await student.fill("#name", "Summary Student");
await student.fill("#email", "summary-student@example.com");
await student.fill("#password", "student-pass-1");
await student.click("button.btn-primary");
await student.waitForURL(`${base}/`);
await student.goto(`${base}/lectures/${lecture.id}`);

assert.equal(await student.locator('[data-pack-shortcuts] a[href="#general-summary"]').count(), 1, "a shortcut to the general summary");
assert.match(await student.locator("[data-pack-shortcuts]").innerText(), /نظرة عامة[\s\S]*ملخص عام/);
assert.ok(await visible(student, "#pack-overview [data-version=ar]"), "the overview opens in Arabic (the site's language)");
assert.ok(!(await visible(student, "#pack-overview [data-version=en]")));
assert.match(await student.locator("#pack-overview [data-version=ar]").innerText(), /حساب نسبة الإشارة إلى الضوضاء/);
assert.equal(await student.locator("#pack-overview [data-version=ar]").getAttribute("dir"), "rtl");
assert.ok(await visible(student, "#general-summary [data-version=ar]"));
if (shots) await student.locator("#pack-overview").screenshot({ path: path.join(shots, "1-overview-ar.png") });
step("the overview and the general summary open in Arabic, with a ✦ shortcut «ملخص عام» after «نظرة عامة»");

await student.locator('#pack-overview button[data-lang="en"]').click();
assert.ok(await shown(student, "#pack-overview [data-version=en]"));
assert.ok(!(await visible(student, "#pack-overview [data-version=ar]")));
assert.equal(await student.locator("#pack-overview [data-version=en]").getAttribute("dir"), "ltr");
assert.ok(await visible(student, "#general-summary [data-version=en]"), "the general summary follows the switch");
assert.equal(await student.locator('#general-summary button[data-lang="en"]').getAttribute("aria-pressed"), "true");
const sheet = student.locator("#general-summary [data-version=en]");
assert.equal(await sheet.locator("h3").count(), 2, "two topic headings");
assert.equal(await sheet.locator("li").count(), 2, "two bullets");
assert.equal(await sheet.locator(".katex").count(), 1, "the formula is typeset");
assert.match(await sheet.innerText(), /<img src=x onerror=alert\(1\)>/, "HTML in the text is shown as text");
assert.equal(await student.locator("#general-summary img").count(), 0, "…and never becomes an element");
if (shots) await student.locator("#general-summary").screenshot({ path: path.join(shots, "2-general-summary-en.png") });
step("«EN» switches both cards to English; the sheet shows headings, bullets and maths, and HTML stays text");

await student.reload();
assert.ok(await shown(student, "#pack-overview [data-version=en]"), "the choice is remembered after a reload");
await student.locator('#general-summary button[data-lang="ar"]').click();
assert.ok(await shown(student, "#pack-overview [data-version=ar]"), "switching in one card switches the other");
step("the choice is remembered on the device, and either card's switch moves both");

await student.locator("#general-summary [data-version=ar] button:has-text('أبلغ عن خطأ')").click();
await student.fill("#general-summary textarea", "الترجمة غير دقيقة");
await student.locator("#general-summary form button[type=submit]").click();
await student.locator("#general-summary [role=status]").waitFor();
await admin.goto(`${base}/manage/reports`);
assert.match(await admin.locator("main").innerText(), /ملخص عام[\s\S]*الإشارة تحمل الكمية المقاسة[\s\S]*الترجمة غير دقيقة/);
assert.match(hub("reports"), /GENERAL_SUMMARY ar/);
step("a report sent while reading Arabic keeps the Arabic text and «ar», labelled «ملخص عام»");

// ---------- a browser where storage throws ----------
const lockedContext = await browser.newContext(phone);
await lockedContext.addInitScript(() => {
  Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });
});
await lockedContext.addCookies(await studentContext.cookies());
const locked = await lockedContext.newPage();
watch(locked, "locked");
await locked.goto(`${base}/lectures/${lecture.id}`);
assert.ok(await visible(locked, "#pack-overview [data-version=ar]"));
await locked.locator('#pack-overview button[data-lang="en"]').click();
assert.ok(await shown(locked, "#general-summary [data-version=en]"));
step("with storage blocked the page still opens in Arabic and the switch still works");

// ---------- a pack without a translation shows no switch; no general summary means no card ----------
const plain = JSON.parse(hub("lecture", "create", "IMS", "Plain lecture", "--json"));
hub("pack", "part", plain.id, "summary", "summary.txt");
await student.goto(`${base}/lectures/${plain.id}`);
assert.equal(await student.locator("#pack-overview button[data-lang]").count(), 0, "no switch without a translation");
assert.equal(await student.locator("#general-summary").count(), 0);
assert.equal(await student.locator('[data-pack-shortcuts] a[href="#general-summary"]').count(), 0);
step("without a translation there is no switch, and without a general summary no card or shortcut");

hub("pack", "part", plain.id, "objectives", "objectives.json");
write("translation-only.json", JSON.stringify({ lang: "ar", objectives: TRANSLATION.objectives, summary: TRANSLATION.summary }));
hub("pack", "part", plain.id, "translation", "translation-only.json");
await student.goto(`${base}/lectures/${plain.id}`);
assert.equal(await student.locator("#pack-overview button[data-lang]").count(), 2, "the overview gets the switch");
assert.equal(await student.locator("#general-summary").count(), 0, "…but no general summary card without one");
assert.equal(await student.locator('[data-pack-shortcuts] a[href="#general-summary"]').count(), 0);
step("a translation without a general summary adds the switch to the overview only");

assert.deepEqual(problems, [], `page errors: ${problems.join("; ")}`);
await browser.close();
console.log("summary e2e: all passed");
