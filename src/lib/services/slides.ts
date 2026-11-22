import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { StoredFile, User } from "@/generated/prisma/client";
import { db } from "../db";
import { paths } from "../env";
import { storedPath } from "../files";
import { runCommand } from "../run";
import { lectureForEdit } from "./content";

type Actor = Pick<User, "id" | "role">;

// Reading a lecture's slides for staff tools (the admin API and the MCP server): the PDF itself,
// its text page by page, and pictures of chosen pages (for diagrams and formulas).
// Text comes from pdf.js, the same library that shows the slides to students: it keeps every page
// and its number. (Ghostscript's text output dropped pages of its own "fast web view" files.)

/** The lecture has no usable PDF; `processing` when a PowerPoint is still being converted. */
export class SlidesUnavailableError extends Error {
  constructor(message: string, readonly processing = false) {
    super(message);
  }
}

/** The lecture's first ready document (or the one asked for), with its PDF. Staff only. */
export async function lectureDocument(actor: Actor, lectureId: string, resourceId?: string | null) {
  await lectureForEdit(actor, lectureId);
  const documents = await db.resource.findMany({
    where: { lectureId, kind: "DOCUMENT", ...(resourceId ? { id: resourceId } : {}) },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    include: { pdfFile: true },
  });
  const ready = documents.find((d) => d.status === "READY" && d.pdfFile);
  if (ready?.pdfFile) return { resource: ready, pdf: ready.pdfFile };
  if (documents.some((d) => d.status === "PROCESSING")) {
    throw new SlidesUnavailableError("The document is still being converted to PDF. Try again in a moment.", true);
  }
  throw new SlidesUnavailableError(documents.length ? "The document could not be converted to PDF." : "This lecture has no document.");
}

/** Opens a stored PDF with pdf.js; call `close` when done. */
async function openPdf(file: StoredFile) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = new Uint8Array(await fs.promises.readFile(storedPath(file)));
  const task = pdfjs.getDocument({ data, useSystemFonts: false, verbosity: 0 });
  return { doc: await task.promise, close: () => task.destroy() };
}

/** Text budget per call, so a long lecture comes in a few parts instead of one huge answer. */
const MAX_TEXT = 60_000;

export type SlidesText = {
  resourceId: string;
  label: string;
  pageCount: number;
  pages: { page: number; text: string }[];
  /** Set when the budget ran out: ask again from this page. */
  nextPage: number | null;
};

/** The text of pages `from`–`to` (1-based, inclusive), page by page. */
export async function slidesText(actor: Actor, lectureId: string, options: { resourceId?: string | null; from?: number; to?: number } = {}): Promise<SlidesText> {
  const { resource, pdf } = await lectureDocument(actor, lectureId, options.resourceId);
  const { doc, close } = await openPdf(pdf);
  try {
    const from = Math.max(1, options.from ?? 1);
    const to = Math.min(doc.numPages, options.to ?? doc.numPages);
    const pages: SlidesText["pages"] = [];
    let used = 0;
    for (let number = from; number <= to; number++) {
      const content = await (await doc.getPage(number)).getTextContent();
      const text = content.items
        .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : ""))
        .join("")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
      if (pages.length > 0 && used + text.length > MAX_TEXT) {
        return { resourceId: resource.id, label: resource.label, pageCount: doc.numPages, pages, nextPage: number };
      }
      used += text.length;
      pages.push({ page: number, text });
    }
    return { resourceId: resource.id, label: resource.label, pageCount: doc.numPages, pages, nextPage: null };
  } finally {
    await close();
  }
}

/** At most this many pictures per call (each is roughly 50–200 KB). */
export const MAX_IMAGES = 6;

/** Pictures (PNG) of the chosen pages, for diagrams, tables and formulas the text cannot carry. */
export async function slideImages(
  actor: Actor,
  lectureId: string,
  pages: number[],
  options: { resourceId?: string | null; bin?: string } = {},
): Promise<{ resourceId: string; pageCount: number; images: { page: number; png: Buffer }[] }> {
  const { resource, pdf } = await lectureDocument(actor, lectureId, options.resourceId);
  const { doc, close } = await openPdf(pdf);
  const pageCount = doc.numPages;
  await close();
  const wanted = [...new Set(pages)].filter((page) => Number.isInteger(page) && page >= 1 && page <= pageCount).sort((a, b) => a - b);
  if (wanted.length === 0) throw new SlidesUnavailableError(`No such page: the slides have pages 1–${pageCount}.`);
  if (wanted.length > MAX_IMAGES) throw new SlidesUnavailableError(`At most ${MAX_IMAGES} pages per call.`);

  const workDir = path.join(paths.tmp, `slides-${randomBytes(8).toString("hex")}`);
  try {
    await fs.promises.mkdir(workDir, { recursive: true });
    await runCommand(
      options.bin ?? process.env.GS_BIN ?? "gs",
      ["-dSAFER", "-dBATCH", "-dNOPAUSE", "-dQUIET", "-sDEVICE=png16m", "-r96", "-dTextAlphaBits=4", "-dGraphicsAlphaBits=4",
        `-sPageList=${wanted.join(",")}`, `-sOutputFile=${path.join(workDir, "page-%04d.png")}`, storedPath(pdf)],
      { timeoutMs: 60_000 },
    );
    const images = await Promise.all(
      wanted.map(async (page, index) => {
        const png = await fs.promises.readFile(path.join(workDir, `page-${String(index + 1).padStart(4, "0")}.png`)).catch(() => null);
        if (!png) throw new SlidesUnavailableError(`Page ${page} could not be drawn; read its text with read_slides instead.`);
        return { page, png };
      }),
    );
    return { resourceId: resource.id, pageCount, images };
  } finally {
    await fs.promises.rm(workDir, { recursive: true, force: true });
  }
}
