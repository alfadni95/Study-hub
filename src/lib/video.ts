import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db } from "./db";
import { env, paths } from "./env";
import { deleteStoredFiles, storeGenerated, storedPath } from "./files";
import { runCommand } from "./run";

export type VideoInfo = {
  duration: number;
  width: number;
  height: number;
  videoCodec: string;
  audioCodec: string | null;
  /** MP4/MOV with H.264 (+ AAC): browsers can play it as it is. */
  webPlayable: boolean;
};

export async function probe(file: string, ffprobe = process.env.FFPROBE_BIN ?? "ffprobe"): Promise<VideoInfo> {
  const out = await runCommand(ffprobe, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file], {
    timeoutMs: 60_000,
    captureStdout: true,
  });
  const data = JSON.parse(out) as {
    format?: { duration?: string; format_name?: string };
    streams?: { codec_type?: string; codec_name?: string; width?: number; height?: number; pix_fmt?: string }[];
  };
  const video = data.streams?.find((s) => s.codec_type === "video");
  const audio = data.streams?.find((s) => s.codec_type === "audio");
  const duration = Number(data.format?.duration);
  if (!video?.width || !video.height || !Number.isFinite(duration) || duration <= 0) throw new Error("this file is not a readable video");
  const container = data.format?.format_name ?? "";
  return {
    duration,
    width: video.width,
    height: video.height,
    videoCodec: video.codec_name ?? "",
    audioCodec: audio?.codec_name ?? null,
    webPlayable:
      /mp4|mov/.test(container) && video.codec_name === "h264" && video.pix_fmt === "yuv420p" && (!audio || audio.codec_name === "aac"),
  };
}

type Options = {
  ffmpeg?: string;
  ffprobe?: string;
  keepOriginal?: boolean;
  timeoutMs?: number;
  onProgress?: (percent: number) => void | Promise<void>;
};

/**
 * Job handler: compresses an uploaded video to a phone-friendly MP4 (H.264 + AAC, at most 720p,
 * playback can start before the whole file has downloaded) and makes a poster image.
 */
export async function transcodeVideo(payload: Record<string, string>, options: Options = {}): Promise<void> {
  const resource = await db.resource.findUnique({ where: { id: payload.resourceId ?? "" }, include: { file: true } });
  if (!resource?.file) return; // deleted in the meantime
  // Already compressed: the job is being run again after a restart that happened at the very end.
  if (resource.status === "READY") return;

  const ffmpeg = options.ffmpeg ?? process.env.FFMPEG_BIN ?? "ffmpeg";
  const keepOriginal = options.keepOriginal ?? env.KEEP_ORIGINAL_VIDEO;
  const original = resource.file;
  const input = storedPath(original);
  const workDir = path.join(paths.tmp, `video-${randomBytes(8).toString("hex")}`);
  const output = path.join(workDir, "video.mp4");
  const posterPath = path.join(workDir, "poster.jpg");
  const baseName = path.parse(original.originalName).name;
  let playableOriginal = false;

  try {
    await fs.promises.mkdir(workDir, { recursive: true });
    const info = await probe(input, options.ffprobe);
    playableOriginal = info.webPlayable;
    // A browser-ready upload is shown straight away; the compressed version replaces it later.
    await db.resource.update({
      where: { id: resource.id },
      data: { durationSec: info.duration, videoFileId: playableOriginal ? original.id : null, progress: 0 },
    });

    try {
      await runCommand(
        ffmpeg,
        ["-y", "-ss", String(Math.min(3, info.duration / 2)), "-i", input, "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", posterPath],
        { timeoutMs: 120_000 },
      );
      const poster = await storeGenerated(posterPath, `${baseName}.jpg`, "image/jpeg");
      const { count } = await db.resource.updateMany({ where: { id: resource.id }, data: { posterFileId: poster.id } });
      // Replace, never pile up: an earlier interrupted run may have left a poster; and if the
      // resource was deleted meanwhile, the new one has no owner.
      await deleteStoredFiles(count === 0 ? [poster.id] : [resource.posterFileId]);
    } catch {
      // no poster is not a reason to fail the video
    }

    let lastSaved = 0;
    let lastPercent = -1;
    const onLine = (line: string) => {
      const match = /^out_time_(?:us|ms)=(\d+)/.exec(line);
      if (!match) return;
      const percent = Math.min(99, Math.floor((Number(match[1]) / 1_000_000 / info.duration) * 100));
      if (percent <= lastPercent) return;
      lastPercent = percent;
      void options.onProgress?.(percent);
      if (Date.now() - lastSaved > 2000) {
        lastSaved = Date.now();
        void db.resource.updateMany({ where: { id: resource.id }, data: { progress: percent } }).catch(() => undefined);
      }
    };
    const encode = [
      "-y", "-i", input,
      "-map", "0:v:0", "-map", "0:a:0?",
      "-vf", "scale=-2:'min(720,ih)'",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "96k", "-ac", "2",
      "-movflags", "+faststart",
      "-progress", "pipe:1", "-nostats",
      output,
    ];
    // "nice" keeps the site responsive while a video is being compressed.
    await runCommand("nice", ["-n", "15", ffmpeg, ...encode], { timeoutMs: options.timeoutMs ?? 8 * 3_600_000, onStdoutLine: onLine });

    const compressed = await storeGenerated(output, `${baseName}.mp4`, "video/mp4");
    // Still there? (the resource may have been deleted while we worked)
    const { count } = await db.resource.updateMany({
      where: { id: resource.id },
      data: { videoFileId: compressed.id, fileId: keepOriginal ? original.id : compressed.id, status: "READY", progress: null, error: null },
    });
    if (count === 0) await deleteStoredFiles([compressed.id]);
    else if (!keepOriginal) await deleteStoredFiles([original.id]);
  } catch (error) {
    const message = (error instanceof Error ? error.message : "compression failed").slice(0, 300);
    await db.resource.updateMany({
      where: { id: resource.id },
      data: playableOriginal
        ? { status: "READY", videoFileId: original.id, progress: null, error: message }
        : { status: "FAILED", videoFileId: null, progress: null, error: message },
    });
    throw error;
  } finally {
    await fs.promises.rm(workDir, { recursive: true, force: true });
  }
}
