import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db } from "./db";
import { paths } from "./env";
import { storeGenerated, storedPath } from "./files";
import { queuePdfOptimization } from "./pdfOptimize";
import { runCommand } from "./run";

/**
 * Job handler: converts an uploaded PowerPoint to PDF with LibreOffice.
 * On failure the resource is marked FAILED (the original stays downloadable) and the error is rethrown.
 */
export async function convertPptx(
  payload: Record<string, string>,
  options: { bin?: string; timeoutMs?: number } = {},
): Promise<void> {
  const resource = await db.resource.findUnique({ where: { id: payload.resourceId ?? "" }, include: { file: true } });
  if (!resource?.file) return; // deleted in the meantime

  const bin = options.bin ?? process.env.SOFFICE_BIN ?? "soffice";
  const timeoutMs = options.timeoutMs ?? 120_000;
  const workDir = path.join(paths.tmp, `convert-${randomBytes(8).toString("hex")}`);
  const extension = resource.file.mime === "application/vnd.ms-powerpoint" ? "ppt" : "pptx";
  const input = path.join(workDir, `input.${extension}`);
  try {
    await fs.promises.mkdir(workDir, { recursive: true });
    await fs.promises.copyFile(storedPath(resource.file), input);
    await runCommand(
      bin,
      [`-env:UserInstallation=file://${path.join(workDir, "profile")}`, "--headless", "--convert-to", "pdf", "--outdir", workDir, input],
      { timeoutMs },
    );
    const output = path.join(workDir, "input.pdf");
    if (!fs.existsSync(output)) throw new Error("the converter produced no PDF");
    const pdf = await storeGenerated(output, `${path.parse(resource.file.originalName).name}.pdf`, "application/pdf");
    await db.resource.update({ where: { id: resource.id }, data: { pdfFileId: pdf.id, pdfOptimizedAt: null, status: "READY", error: null } });
    await queuePdfOptimization(resource.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "conversion failed";
    await db.resource.updateMany({ where: { id: resource.id }, data: { status: "FAILED", error: message.slice(0, 300) } });
    throw error;
  } finally {
    await fs.promises.rm(workDir, { recursive: true, force: true });
  }
}
