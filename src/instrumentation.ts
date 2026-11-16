// Runs once when the server starts (not during `next build`).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { ensureDataDirs } = await import("./lib/env");
  const { seedAdmin } = await import("./lib/seed");
  ensureDataDirs();
  await seedAdmin();
}
