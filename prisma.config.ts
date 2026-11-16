import path from "node:path";
import { defineConfig } from "prisma/config";

// The database always lives at DATA_DIR/db.sqlite (same rule as src/lib/env.ts).
const dataDir = path.resolve(process.env.DATA_DIR || "./data");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DATABASE_URL || `file:${path.join(dataDir, "db.sqlite")}` },
});
