import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db } from "./db";
import { paths } from "./env";
import { deleteStoredFiles, storeGenerated, storedPath } from "./files";
import { runCommand } from "./run";
import { probe } from "./video";

type Options = { ffmpeg?: string; ffprobe?: string; timeoutMs?: number; onProgress?: (percent: number) => void | Promise<void> };

/** What has to match for parts to be joined as they are (no re-encoding). */
type Format = { video: string; width: number; height: number; fps: string; audio: string | null; sampleRate: string | null; channels: number | null };

async function formatOf(file: string, ffprobe: string): Promise<Format> {
  const out = await runCommand(ffprobe, ["-v", "error", "-print_format", "json", "-show_streams", file], { timeoutMs: 60_000, captureStdout: true });
  const streams = (JSON.parse(out) as { streams?: Record<string, unknown>[] }).streams ?? [];
  const video = streams.find((s) => s.codec_type === "video");
  const audio = streams.find((s) => s.codec_type === "audio");
  if (!video) throw new Error(`no video stream in ${path.basename(file)}`);
  return {
    video: String(video.codec_name),
    width: Number(video.width),
    height: Number(video.height),
    fps: String(video.r_frame_rate),
    audio: audio ? String(audio.codec_name) : null,
    sampleRate: audio ? String(audio.sample_rate) : null,
    channels: audio ? Number(audio.channels) : null,
  };
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/**
 * Job handler: joins the first part and the parts listed in `partIds` (in that order) into one MP4
 * that replaces the first part's video. Parts in the same format are joined without re-encoding;
 * otherwise they are re-encoded with the compression settings at the first part's size. On success
 * the other parts and all old files are deleted; on failure nothing is touched except a message on
 * the first part.
 */
export async function mergeVideoParts(payload: Record<string, string>, options: Options = {}): Promise<void> {
  const ffmpeg = options.ffmpeg ?? process.env.FFMPEG_BIN ?? "ffmpeg";
  const ffprobe = options.ffprobe ?? process.env.FFPROBE_BIN ?? "ffprobe";
  const target = await db.resource.findUnique({ where: { id: payload.resourceId ?? "" }, include: { videoFile: true } });
  if (!target) return; // deleted in the meantime
  const workDir = path.join(paths.tmp, `merge-${randomBytes(8).toString("hex")}`);
  const output = path.join(workDir, "merged.mp4");

  try {
    const partIds = (payload.partIds ?? "").split(",").filter(Boolean);
    const others = await db.resource.findMany({ where: { id: { in: partIds } }, include: { videoFile: true } });
    const parts = [target, ...partIds.map((id) => others.find((r) => r.id === id))];
    if (parts.some((p) => !p?.videoFile || p.lectureId !== target.lectureId)) throw new Error("a part was removed or is not ready");
    const files = parts.map((p) => storedPath(p!.videoFile!));
    const formats = await Promise.all(files.map((file) => formatOf(file, ffprobe)));
    const durations = await Promise.all(files.map(async (file) => (await probe(file, ffprobe)).duration));
    const total = durations.reduce((sum, d) => sum + d, 0);
    await fs.promises.mkdir(workDir, { recursive: true });

    let lastSaved = 0;
    let lastPercent = -1;
    const onLine = (line: string) => {
      const match = /^out_time_(?:us|ms)=(\d+)/.exec(line);
      if (!match) return;
      const percent = Math.min(99, Math.floor((Number(match[1]) / 1_000_000 / total) * 100));
      if (percent <= lastPercent) return;
      lastPercent = percent;
      void options.onProgress?.(percent);
      if (Date.now() - lastSaved > 2000) {
        lastSaved = Date.now();
        void db.resource.updateMany({ where: { id: target.id }, data: { progress: percent } }).catch(() => undefined);
      }
    };
    const timeoutMs = options.timeoutMs ?? 8 * 3_600_000;
    const same = formats.every((f) => JSON.stringify(f) === JSON.stringify(formats[0])) && formats[0].video === "h264";

    if (same) {
      // Same recording settings: put the streams one after the other (seconds, no quality loss).
      const list = path.join(workDir, "parts.txt");
      await fs.promises.writeFile(list, files.map((file) => `file '${file.replace(/'/g, "'\\''")}'`).join("\n"));
      await runCommand(ffmpeg, ["-y", "-f", "concat", "-safe", "0", "-i", list, "-map", "0:v:0", "-map", "0:a:0?", "-c", "copy", "-movflags", "+faststart", "-progress", "pipe:1", "-nostats", output], { timeoutMs, onStdoutLine: onLine });
    } else {
      // Different settings: bring every part to the first part's size, frame rate and sound, then encode once.
      const { width, height, fps } = formats[0];
      const [w, h] = [even(width), even(height)];
      const withSound = formats.some((f) => f.audio);
      const inputs: string[] = [];
      const filters: string[] = [];
      const labels: string[] = [];
      files.forEach((file) => inputs.push("-i", file));
      let extra = files.length;
      formats.forEach((format, i) => {
        filters.push(`[${i}:v:0]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p[v${i}]`);
        labels.push(`[v${i}]`);
        if (!withSound) return;
        let source = `${i}:a:0`;
        if (!format.audio) {
          inputs.push("-f", "lavfi", "-t", String(durations[i]), "-i", "anullsrc=r=48000:cl=stereo");
          source = `${extra}:a:0`;
          extra += 1;
        }
        filters.push(`[${source}]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`);
        labels.push(`[a${i}]`);
      });
      filters.push(`${labels.join("")}concat=n=${files.length}:v=1:a=${withSound ? 1 : 0}[v]${withSound ? "[a]" : ""}`);
      const encode = [
        "-y", ...inputs,
        "-filter_complex", filters.join(";"),
        "-map", "[v]", ...(withSound ? ["-map", "[a]"] : []),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-pix_fmt", "yuv420p",
        ...(withSound ? ["-c:a", "aac", "-b:a", "96k", "-ac", "2"] : []),
        "-movflags", "+faststart",
        "-progress", "pipe:1", "-nostats",
        output,
      ];
      await runCommand("nice", ["-n", "15", ffmpeg, ...encode], { timeoutMs, onStdoutLine: onLine });
    }

    const joined = await probe(output, ffprobe);
    const baseName = path.parse(target.videoFile!.originalName).name;
    const merged = await storeGenerated(output, `${baseName}.mp4`, "video/mp4");
    const { count } = await db.resource.updateMany({
      where: { id: target.id },
      data: { videoFileId: merged.id, fileId: merged.id, durationSec: joined.duration, status: "READY", progress: null, error: null },
    });
    if (count === 0) {
      await deleteStoredFiles([merged.id]);
      return;
    }
    const rest = parts.slice(1).map((p) => p!);
    await db.resource.deleteMany({ where: { id: { in: rest.map((p) => p.id) } } });
    await deleteStoredFiles([
      target.fileId,
      target.videoFileId,
      ...rest.flatMap((p) => [p.fileId, p.videoFileId, p.posterFileId, p.pdfFileId]),
    ].filter((id) => id !== merged.id));
  } catch (error) {
    const message = `merge failed: ${error instanceof Error ? error.message : "unknown error"}`.slice(0, 300);
    await db.resource.updateMany({ where: { id: target.id }, data: { status: "READY", progress: null, error: message } });
    throw error;
  } finally {
    await fs.promises.rm(workDir, { recursive: true, force: true });
  }
}
