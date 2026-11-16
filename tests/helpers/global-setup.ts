import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Build one migrated template database; each test file gets its own copy (see setup.ts).
export default function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studyhub-template-"));
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, DATA_DIR: dir, DATABASE_URL: "" },
    stdio: "pipe",
  });
  process.env.TEST_TEMPLATE_DB = path.join(dir, "db.sqlite");
  return () => fs.rmSync(dir, { recursive: true, force: true });
}
