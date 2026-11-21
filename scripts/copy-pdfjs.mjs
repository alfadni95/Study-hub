// Copies the pdf.js worker and its data files into /public so they are served from our own
// origin (no CDN). Runs after `npm install`.
// The worker is the *legacy* build: the default one calls the newest JavaScript functions with no
// fallback, so the slides never open on phones whose browser is a few versions behind.
// next.config.ts points the page side at the legacy build too; both must stay the same build.
import fs from "node:fs";
import path from "node:path";

const from = path.resolve("node_modules/pdfjs-dist");
const to = path.resolve("public/pdfjs");
if (fs.existsSync(from)) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(to, { recursive: true });
  fs.copyFileSync(path.join(from, "legacy/build/pdf.worker.min.mjs"), path.join(to, "pdf.worker.min.mjs"));
  for (const dir of ["cmaps", "standard_fonts", "wasm"]) {
    if (fs.existsSync(path.join(from, dir))) fs.cpSync(path.join(from, dir), path.join(to, dir), { recursive: true });
  }
}
