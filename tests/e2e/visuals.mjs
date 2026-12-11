// End-to-end check of the infographic and mind map (docs/superpowers/specs/2026-12-11-infographic-mindmap-design.md)
// against a running, freshly seeded server:
//
//   BASE_URL=http://localhost:3000 ADMIN_EMAIL=… ADMIN_PASSWORD=… node tests/e2e/visuals.mjs [screenshot-dir]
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
const work = fs.mkdtempSync(path.join(os.tmpdir(), "visuals-"));

let token = "";
function hub(...args) {
  const result = spawnSync(process.execPath, [path.join(root, "tools/hub"), ...args], { cwd: work, encoding: "utf8", env: { ...process.env, HUB_URL: base, HUB_API_TOKEN: token } });
  assert.equal(result.status, 0, `hub ${args.join(" ")} failed:\n${result.stderr}${result.stdout}`);
  return result.stdout;
}

const MAP = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"></head><body>
<ul id="map"><li><button id="centre">Signals and noise</button><ul id="branches" hidden><li>Random signals</li><li>Interference</li></ul></li></ul>
<script>document.getElementById("centre").onclick = () => { document.getElementById("branches").hidden = !document.getElementById("branches").hidden; };</script>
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
/** A PNG of a simple infographic, made with the same script Claude Code uses. */
function infographic(name, title) {
  const html = path.join(work, `${name}.html`);
  fs.writeFileSync(html, `<!doctype html><html><body style="margin:0;font-family:sans-serif"><h1 style="background:#0f766e;color:#fff;margin:0;padding:24px">${title}</h1><p style="padding:24px;height:600px">SNR = 10 log(Ps/Pn)</p></body></html>`);
  const png = path.join(work, `${name}.png`);
  const result = spawnSync(process.execPath, [path.join(root, "tools/render-infographic.mjs"), html, png], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /1080 ×/);
  return png;
}

// ---------- admin: a lecture; mind map and infographic sent by tools/hub ----------
const adminContext = await browser.newContext(phone);
const admin = await login(adminContext, adminEmail, adminPassword);
watch(admin, "admin");
await admin.goto(`${base}/admin/tokens`);
await admin.fill("input[name=name]", "e2e visuals");
await admin.click("form:has(input[name=name]) button[type=submit]");
await admin.waitForSelector("input[readonly]");
token = await admin.inputValue("input[readonly]");
hub("course", "create", "IMS", "Measurement Systems");
const lecture = JSON.parse(hub("lecture", "create", "IMS", "Signals and Noise", "--json"));
fs.writeFileSync(path.join(work, "map.html"), MAP);
hub("pack", "part", lecture.id, "mindmap", "map.html");
const folder = path.join(work, "pack");
fs.mkdirSync(folder);
fs.copyFileSync(infographic("first", "First version"), path.join(folder, "infographic.png"));
assert.match(hub("pack", "put", lecture.id, folder), /Infographic uploaded/);
const raw = JSON.parse(hub("pack", "get", lecture.id));
assert.equal(raw.mindmap, MAP);
assert.match(raw.infographic, /^\/api\/files\//);
step("tools/hub sent the mind map and, from a pack folder, the infographic image (rendered at 1080 px)");

// ---------- admin replaces the image in the site ----------
await admin.goto(`${base}/manage/lectures/${lecture.id}`);
const firstSrc = await admin.locator("#infographic-manage img").getAttribute("src");
await admin.setInputFiles("#infographic-manage input[type=file]", infographic("second", "Second version"));
await admin.waitForFunction((old) => {
  const img = document.querySelector("#infographic-manage img");
  return img && img.getAttribute("src") !== old;
}, firstSrc, { timeout: 30_000 });
assert.equal((await admin.request.get(`${base}${firstSrc}`)).status(), 404, "the replaced image is gone");
step("the admin replaced the image on the lecture's management page; the old file is deleted");

await admin.goto(`${base}/admin/invites`);
await admin.click("button.btn-primary");
await admin.waitForSelector("input[readonly]");
const invite = (await admin.inputValue("input[readonly]")).replace(/^https?:\/\/[^/]+/, base);

// ---------- student ----------
const studentContext = await browser.newContext(phone);
const student = await studentContext.newPage();
watch(student, "student");
await student.goto(invite);
await student.fill("#name", "Visual Student");
await student.fill("#email", "visual-student@example.com");
await student.fill("#password", "student-pass-1");
await student.click("button.btn-primary");
await student.waitForURL(`${base}/`);
await student.goto(`${base}/lectures/${lecture.id}`);

for (const id of ["infographic", "mindmap"]) assert.equal(await student.locator(`[data-pack-shortcuts] a[href="#${id}"]`).count(), 1, `shortcut to #${id}`);
assert.match(await student.locator("[data-pack-shortcuts]").innerText(), /إنفوجرافيك[\s\S]*خرائط ذهنية/);
const image = student.locator("#infographic img");
await image.scrollIntoViewIfNeeded();
await student.waitForFunction(() => document.querySelector("#infographic img")?.naturalWidth === 1080, null, { timeout: 15_000 });
assert.equal(await student.locator('#infographic a[href$="download=1"]').count(), 1, "a download button");
const download = await studentContext.request.get(`${base}${await student.locator('#infographic a[href$="download=1"]').getAttribute("href")}`);
assert.equal(download.status(), 200);
assert.match(download.headers()["content-disposition"], /^attachment/);
if (shots) await student.locator("#infographic").screenshot({ path: path.join(shots, "1-infographic.png") });
step("the student sees the infographic at full width, with a download button and a shortcut");

await student.locator("#mindmap button.btn-primary").click();
const frame = student.locator('#mindmap iframe[sandbox="allow-scripts allow-popups"]');
await frame.waitFor();
const map = student.frameLocator("#mindmap iframe");
await map.locator("#centre").click();
await map.locator("text=Random signals").waitFor();
if (shots) await student.locator("#mindmap").screenshot({ path: path.join(shots, "2-mindmap.png") });
step("«افتح الخريطة» opens the mind map in the sandboxed frame and its branches open on tap");

await student.locator("#mindmap button:has-text('أبلغ عن خطأ')").click();
await student.fill("#mindmap textarea", "Branch 2 is missing a formula");
await student.locator("#mindmap form button[type=submit]").click();
await student.locator("#mindmap [role=status]").waitFor();
await admin.goto(`${base}/manage/reports`);
assert.match(await admin.locator("main").innerText(), /خرائط ذهنية[\s\S]*Branch 2 is missing a formula/);
step("a report on the mind map reaches the staff, labelled «خرائط ذهنية»");

// ---------- removing the image ----------
await admin.goto(`${base}/manage/lectures/${lecture.id}`);
await admin.click("#infographic-manage [data-delete-infographic]");
await admin.waitForSelector("#infographic-manage img", { state: "detached" });
await student.reload();
await student.waitForSelector("#mindmap");
assert.equal(await student.locator("#infographic").count(), 0);
assert.equal(await student.locator('[data-pack-shortcuts] a[href="#infographic"]').count(), 0);
step("after the admin removes the image, the card and its shortcut disappear; the mind map stays");

assert.deepEqual(problems, [], `page errors: ${problems.join("; ")}`);
await browser.close();
console.log("visuals e2e: all passed");
