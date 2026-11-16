import { spawn } from "node:child_process";

/**
 * Runs a program and stops it (and its children) if it takes longer than the timeout.
 * Resolves with what it printed; rejects with a short message on failure.
 */
export function runCommand(
  bin: string,
  args: string[],
  options: { timeoutMs: number; onStdoutLine?: (line: string) => void; captureStdout?: boolean },
): Promise<string> {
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
      else if (code !== 0) {
        const last = stderr.trim().split("\n").pop() ?? "";
        reject(new Error(`exited with code ${code}${last ? `: ${last.slice(0, 200)}` : ""}`));
      } else resolve(stdout);
    });
  });
}
