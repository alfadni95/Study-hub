import { spawn } from "node:child_process";

type RunOptions = {
  timeoutMs: number;
  onStdoutLine?: (line: string) => void;
  captureStdout?: boolean;
  /** Exit codes that count as success besides 0 (e.g. qpdf's 3: "done, with warnings"). */
  okCodes?: number[];
};

/**
 * Runs a program and stops it (and its children) if it takes longer than the timeout.
 * Resolves with what it printed; rejects with a short message on failure.
 */
export async function runCommand(bin: string, args: string[], options: RunOptions): Promise<string> {
  return (await run(bin, args, options)).stdout;
}

/** Like runCommand, but resolves with the exit code (0 or one of `okCodes`). */
export async function runCommandCode(bin: string, args: string[], options: RunOptions): Promise<number> {
  return (await run(bin, args, options)).code;
}

function run(bin: string, args: string[], options: RunOptions): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"], detached: true });
    let stdout = "";
    let stderr = "";
    let pending = "";
    let timedOut = false;
    child.stdout?.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      if (options.captureStdout && stdout.length < 1_000_000) stdout += text;
      if (options.onStdoutLine) {
        const lines = (pending + text).split("\n");
        pending = lines.pop() ?? "";
        lines.forEach(options.onStdoutLine);
      }
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-2000); // keep the end, where the real error is
    });
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid!, "SIGKILL"); // the whole process group
      } catch {
        child.kill("SIGKILL");
      }
    }, options.timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(new Error(`could not start ${bin.split("/").pop()} (${error.message})`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) reject(new Error(`timed out after ${Math.round(options.timeoutMs / 1000)} s`));
      else if (code !== 0 && !(code !== null && options.okCodes?.includes(code))) {
        const last = stderr.trim().split("\n").pop() ?? "";
        reject(new Error(`exited with code ${code}${last ? `: ${last.slice(0, 200)}` : ""}`));
      } else resolve({ code: code ?? 0, stdout });
    });
  });
}
