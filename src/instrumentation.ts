// Runs once when the server starts (not during `next build`).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { ensureDataDirs } = await import("./lib/env");
  const { seedAdmin } = await import("./lib/seed");
  const { registerHandler, startJobRunner } = await import("./lib/jobs");
  const { convertPptx } = await import("./lib/convert");
  ensureDataDirs();
  await (await import("./lib/files")).cleanTmp();
  await seedAdmin();
  await (await import("./lib/search")).ensureSearchIndex();
  registerHandler("convert-pptx", (payload) => convertPptx(payload));
  const { transcodeVideo } = await import("./lib/video");
  registerHandler("transcode-video", (payload) => transcodeVideo(payload));
  const { mergeVideoParts } = await import("./lib/videoMerge");
  registerHandler("merge-videos", (payload) => mergeVideoParts(payload));
  await startJobRunner();
  (await import("./lib/housekeeping")).startHousekeeping();
}
