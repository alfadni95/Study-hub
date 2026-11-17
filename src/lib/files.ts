import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import type { StoredFile } from "@/generated/prisma/client";
import { db } from "./db";
import { env, paths } from "./env";

export class FileRejectedError extends Error {
  constructor() {
    super("This file type is not accepted.");
    this.name = "FileRejectedError";
  }
}
export class FileTooLargeError extends Error {
  constructor() {
    super("The file is larger than the limit.");
    this.name = "FileTooLargeError";
  }
}

export type FileKind = "pdf" | "ppt" | "pptx" | "mp3" | "m4a" | "wav" | "ogg" | "image" | "video";

const starts = (bytes: Buffer, signature: number[] | string, offset = 0) => {
  const sig = typeof signature === "string" ? Buffer.from(signature, "latin1") : Buffer.from(signature);
  return bytes.length >= offset + sig.length && bytes.subarray(offset, offset + sig.length).equals(sig);
};

/** Each accepted extension with its type and a check of the file's first bytes. */
const TYPES: Record<string, { kind: FileKind; mime: string; matches: (b: Buffer) => boolean }> = {
  pdf: { kind: "pdf", mime: "application/pdf", matches: (b) => starts(b, "%PDF-") },
  pptx: {
    kind: "pptx",
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    matches: (b) => starts(b, "PK\x03\x04"),
  },
  ppt: { kind: "ppt", mime: "application/vnd.ms-powerpoint", matches: (b) => starts(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) },
  mp3: { kind: "mp3", mime: "audio/mpeg", matches: (b) => starts(b, "ID3") || (b.length > 1 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0) },
  m4a: { kind: "m4a", mime: "audio/mp4", matches: (b) => starts(b, "ftyp", 4) },
  wav: { kind: "wav", mime: "audio/wav", matches: (b) => starts(b, "RIFF") && starts(b, "WAVE", 8) },
  ogg: { kind: "ogg", mime: "audio/ogg", matches: (b) => starts(b, "OggS") },
  png: { kind: "image", mime: "image/png", matches: (b) => starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  jpg: { kind: "image", mime: "image/jpeg", matches: (b) => starts(b, [0xff, 0xd8, 0xff]) },
  jpeg: { kind: "image", mime: "image/jpeg", matches: (b) => starts(b, [0xff, 0xd8, 0xff]) },
  webp: { kind: "image", mime: "image/webp", matches: (b) => starts(b, "RIFF") && starts(b, "WEBP", 8) },
  mp4: { kind: "video", mime: "video/mp4", matches: (b) => starts(b, "ftyp", 4) },
  m4v: { kind: "video", mime: "video/mp4", matches: (b) => starts(b, "ftyp", 4) },
  mov: { kind: "video", mime: "video/quicktime", matches: (b) => ["ftyp", "moov", "wide", "free", "mdat"].some((atom) => starts(b, atom, 4)) },
  mkv: { kind: "video", mime: "video/x-matroska", matches: (b) => starts(b, [0x1a, 0x45, 0xdf, 0xa3]) },
  webm: { kind: "video", mime: "video/webm", matches: (b) => starts(b, [0x1a, 0x45, 0xdf, 0xa3]) },
};

export const VIDEO_EXTENSIONS = ["mp4", "m4v", "mov", "mkv", "webm"];

type Segment = { marker: number; start: number; end: number };

/** The header segments of a JPEG up to the image data, or null when the file is not laid out as one. */
function jpegSegments(input: Buffer): { segments: Segment[]; rest: number } | null {
  if (input.length < 4 || input[0] !== 0xff || input[1] !== 0xd8) return null;
  const segments: Segment[] = [];
  let i = 2;
  while (i + 1 < input.length) {
    if (input[i] !== 0xff) return null;
    const marker = input[i + 1];
    if (marker === 0xff) {
      i += 1; // fill byte
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return { segments, rest: i }; // image data (or end) from here on
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      segments.push({ marker, start: i, end: i + 2 });
      i += 2;
      continue;
    }
    if (i + 4 > input.length) return null;
    const length = input.readUInt16BE(i + 2);
    if (length < 2 || i + 2 + length > input.length) return null;
    segments.push({ marker, start: i, end: i + 2 + length });
    i += 2 + length;
  }
  return null; // no image data: truncated
}

/** The EXIF Orientation (1–8) of a JPEG, or null when it has none. */
export function jpegOrientation(input: Buffer): number | null {
  const parsed = jpegSegments(input);
  if (!parsed) return null;
  for (const { marker, start, end } of parsed.segments) {
    if (marker !== 0xe1) continue;
    const body = input.subarray(start + 4, end);
    if (body.subarray(0, 6).toString("latin1") !== "Exif\0\0") continue;
    const tiff = body.subarray(6);
    const little = tiff.subarray(0, 2).toString("latin1") === "II";
    if (!little && tiff.subarray(0, 2).toString("latin1") !== "MM") continue;
    const u16 = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
    const u32 = (at: number) => (little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
    try {
      const ifd = u32(4);
      const count = u16(ifd);
      for (let entry = 0; entry < count; entry++) {
        const at = ifd + 2 + entry * 12;
        if (u16(at) === 0x0112) {
          const value = u16(at + 8);
          return value >= 1 && value <= 8 ? value : null;
        }
      }
    } catch {
      return null; // offsets outside the block: no usable orientation
    }
  }
  return null;
}

/** A minimal EXIF block that only says how the photo is turned. */
function orientationApp1(orientation: number): Buffer {
  const body = Buffer.concat([
    Buffer.from("Exif\0\0MM\0\x2a\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01", "latin1"),
    Buffer.from([0, orientation, 0, 0]),
    Buffer.from([0, 0, 0, 0]), // no next IFD
  ]);
  return Buffer.concat([Buffer.from([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 0xff]), body]);
}

/**
 * Removes the metadata segments of a JPEG — APP1 (EXIF/XMP, where phones put the GPS position)
 * and COM — and keeps everything else byte for byte. The EXIF orientation is written back on its
 * own, so a photo taken upright stays upright. A JPEG whose layout cannot be read is refused
 * rather than stored with its metadata; anything that is not a JPEG is returned unchanged.
 */
export function stripJpegMetadata(input: Buffer): Buffer {
  if (input.length < 2 || input[0] !== 0xff || input[1] !== 0xd8) return input;
  const parsed = jpegSegments(input);
  if (!parsed) throw new FileRejectedError();
  const orientation = jpegOrientation(input);
  const kept: Buffer[] = [input.subarray(0, 2)];
  let orientationWritten = !orientation || orientation === 1;
  for (const { marker, start, end } of parsed.segments) {
    if (marker === 0xe1 || marker === 0xfe) {
      if (!orientationWritten && marker === 0xe1) {
        kept.push(orientationApp1(orientation!));
        orientationWritten = true;
      }
      continue;
    }
    kept.push(input.subarray(start, end));
  }
  kept.push(input.subarray(parsed.rest));
  return Buffer.concat(kept);
}

/** Accepts a file only when its extension is allowed AND its first bytes match that type. */
export function sniffKind(firstBytes: Buffer, originalName: string): { kind: FileKind; mime: string } | null {
  const type = TYPES[path.extname(originalName).slice(1).toLowerCase()];
  if (!type || !type.matches(firstBytes)) return null;
  return { kind: type.kind, mime: type.mime };
}

/** The display name only: no folders, no control characters. Never used to build a path. */
export function cleanName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  return base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200) || "file";
}

export const maxUploadBytes = () => Math.floor(env.MAX_UPLOAD_MB * 1024 * 1024);

/**
 * Streams an upload to disk under a random name. The file is checked (size while streaming,
 * type from its first bytes) and removed again if it is not acceptable.
 */
export async function storeUpload(
  stream: Readable,
  originalName: string,
  options: { maxBytes?: number } = {},
): Promise<StoredFile & { kind: FileKind }> {
  const maxBytes = options.maxBytes ?? maxUploadBytes();
  const name = cleanName(originalName);
  const storedName = randomBytes(16).toString("hex");
  const tmpPath = path.join(paths.tmp, `${storedName}.part`);
  let size = 0;
  let head = Buffer.alloc(0);
  // Over the limit: stop writing but keep reading, so the request body is consumed cleanly,
  // then fail at the end. (The upload route also refuses oversized requests up front.)
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;
      if (size > maxBytes) return done();
      if (head.length < 64) head = Buffer.concat([head, chunk]).subarray(0, 64);
      done(null, chunk);
    },
    flush(done) {
      done(size > maxBytes ? new FileTooLargeError() : null);
    },
  });
  try {
    await pipeline(stream, meter, fs.createWriteStream(tmpPath));
    const type = sniffKind(head, name);
    if (!type) throw new FileRejectedError();
    await fs.promises.rename(tmpPath, path.join(paths.uploads, storedName));
    const row = await db.storedFile.create({ data: { storedName, originalName: name, mime: type.mime, size } });
    return { ...row, kind: type.kind };
  } catch (error) {
    await fs.promises.rm(tmpPath, { force: true });
    throw error;
  }
}

/** Registers a file that the server itself produced (e.g. a converted PDF). The source file is moved. */
export async function storeGenerated(sourcePath: string, originalName: string, mime: string): Promise<StoredFile> {
  const storedName = randomBytes(16).toString("hex");
  const target = path.join(paths.uploads, storedName);
  // Move rather than copy (no second copy of a large video); copy only across file systems.
  await fs.promises.rename(sourcePath, target).catch(async (error: NodeJS.ErrnoException) => {
    if (error.code !== "EXDEV") throw error;
    await fs.promises.copyFile(sourcePath, target);
    await fs.promises.rm(sourcePath, { force: true });
  });
  const { size } = await fs.promises.stat(target);
  return db.storedFile.create({ data: { storedName, originalName: cleanName(originalName), mime, size } });
}

/** Full path of a stored file. The name comes from the database, never from a request. */
export function storedPath(file: Pick<StoredFile, "storedName">): string {
  if (!/^[0-9a-f]{32}$/.test(file.storedName)) throw new Error("Unexpected stored file name");
  return path.join(paths.uploads, file.storedName);
}

/** Removes files from the database and the disk. */
export async function deleteStoredFiles(ids: (string | null | undefined)[]): Promise<void> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return;
  const files = await db.storedFile.findMany({ where: { id: { in: unique } } });
  await db.storedFile.deleteMany({ where: { id: { in: unique } } });
  await Promise.all(files.map((file) => fs.promises.rm(storedPath(file), { force: true })));
}

/** Parses a single HTTP byte range. null = send everything; "invalid" = answer 416. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | "invalid" | null {
  if (!header) return null;
  if (!header.startsWith("bytes=")) return "invalid";
  const spec = header.slice(6).trim();
  if (spec.includes(",")) return null;
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match || (match[1] === "" && match[2] === "")) return "invalid";
  if (match[1] === "") {
    const length = Number(match[2]);
    if (length === 0) return "invalid";
    return { start: Math.max(0, size - length), end: size - 1 };
  }
  const start = Number(match[1]);
  const end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  if (start >= size || end < start) return "invalid";
  return { start, end };
}

/**
 * Run at server start: removes leftovers of interrupted uploads and conversions, but keeps the
 * partial files of resumable uploads so they can continue after a restart.
 */
export async function cleanTmp(): Promise<void> {
  const keep = new Set((await db.upload.findMany({ where: { resourceId: null }, select: { tmpName: true } })).map((u) => u.tmpName));
  const entries = await fs.promises.readdir(paths.tmp).catch(() => [] as string[]);
  await Promise.all(
    entries.filter((entry) => !keep.has(entry)).map((entry) => fs.promises.rm(path.join(paths.tmp, entry), { recursive: true, force: true })),
  );
}

/** Turns a complete file that is already on disk (in tmp) into a stored file, after checking its type. */
export async function adoptFile(tmpPath: string, originalName: string): Promise<StoredFile & { kind: FileKind }> {
  const name = cleanName(originalName);
  const handle = await fs.promises.open(tmpPath, "r");
  const head = Buffer.alloc(64);
  const { bytesRead } = await handle.read(head, 0, 64, 0);
  await handle.close();
  const type = sniffKind(head.subarray(0, bytesRead), name);
  if (!type) throw new FileRejectedError();
  const storedName = randomBytes(16).toString("hex");
  const { size } = await fs.promises.stat(tmpPath);
  await fs.promises.rename(tmpPath, path.join(paths.uploads, storedName));
  const row = await db.storedFile.create({ data: { storedName, originalName: name, mime: type.mime, size } });
  return { ...row, kind: type.kind };
}
