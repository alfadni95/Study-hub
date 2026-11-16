import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Runs before each test file's imports: a private data directory with a migrated database.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studyhub-test-"));
fs.copyFileSync(process.env.TEST_TEMPLATE_DB!, path.join(dir, "db.sqlite"));
for (const d of ["uploads", "tmp", "backups"]) fs.mkdirSync(path.join(dir, d));
process.env.DATA_DIR = dir;
process.env.APP_URL = "http://localhost:3000";
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret-1234";
process.env.ADMIN_EMAIL = "admin@example.com";
process.env.ADMIN_PASSWORD = "admin-password-1";
delete process.env.MAX_UPLOAD_MB;
