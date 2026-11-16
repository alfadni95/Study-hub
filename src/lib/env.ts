import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

const bool = z
  .string()
  .optional()
  .transform((v) => v === "true" || v === "1");

const schema = z.object({
  APP_URL: z.string().url({ message: "APP_URL must be a full URL such as https://hub.example.com" }),
  SESSION_SECRET: z.string().min(32, { message: "SESSION_SECRET must be at least 32 characters" }),
  ADMIN_EMAIL: z.string().email({ message: "ADMIN_EMAIL must be an email address" }),
  ADMIN_PASSWORD: z.string().min(8, { message: "ADMIN_PASSWORD must be at least 8 characters" }),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(500),
  MAX_VIDEO_UPLOAD_GB: z.coerce.number().positive().default(4),
  KEEP_ORIGINAL_VIDEO: bool,
  DATA_DIR: z.string().default("./data"),
});

export type Env = z.infer<typeof schema>;

export function parseEnv(raw: Record<string, string | undefined>): Env {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment: ${problems}`);
  }
  return result.data;
}

let cached: Env | undefined;
/** Parsed lazily so `next build` does not need the runtime secrets. */
export const env: Env = new Proxy({} as Env, {
  get(_t, key: string) {
    cached ??= parseEnv(process.env);
    return cached[key as keyof Env];
  },
});

// DATA_DIR is read directly (not through `env`) so the database path is available at build time.
const dataDir = () => path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || "./data");
export const paths = {
  get root() { return dataDir(); },
  get db() { return path.join(dataDir(), "db.sqlite"); },
  get uploads() { return path.join(dataDir(), "uploads"); },
  get tmp() { return path.join(dataDir(), "tmp"); },
  get backups() { return path.join(dataDir(), "backups"); },
};

export function ensureDataDirs(): void {
  for (const dir of [paths.root, paths.uploads, paths.tmp, paths.backups]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}
