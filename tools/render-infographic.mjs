#!/usr/bin/env node
// Renders an infographic designed as an HTML page to a PNG for the study pack:
//
//   node tools/render-infographic.mjs infographic.html infographic.png
//
// The page is laid out 540 CSS px wide (a phone) and captured at scale 2, so the image is 1080 px
// wide and as tall as the page. Needs Playwright with Chromium.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("usage: node tools/render-infographic.mjs <infographic.html> <out.png>");
  process.exit(1);
}
if (!fs.existsSync(input)) {
  console.error(`not found: ${input}`);
  process.exit(1);
}
const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch();
try {
  // A short viewport so the full-page shot is exactly as tall as the content (no blank space under a short page).
  const page = await browser.newPage({ viewport: { width: 540, height: 200 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(pathToFileURL(path.resolve(input)).href, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  if (width > 540) console.warn(`warning: the page is ${width} px wide (more than 540): part of it is cut off`);
  await page.screenshot({ path: output, fullPage: true });
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const size = fs.statSync(output).size;
  console.log(`saved ${output}: 1080 × ${height * 2} px, ${(size / 1024 / 1024).toFixed(2)} MB`);
  if (size > 8 * 1024 * 1024) console.warn("warning: larger than 8 MB; the site will refuse it (simplify the page or shorten it)");
  if (errors.length) console.warn(`page errors: ${errors.join("; ")}`);
} finally {
  await browser.close();
}
