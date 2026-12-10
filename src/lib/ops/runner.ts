import { execFile } from "node:child_process";
import os from "node:os";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export function isLinux(): boolean {
  return os.platform() === "linux";
}

export interface CmdResult {
  stdout: string;
  stderr: string;
  code: number;
}

export async function runCmd(
  bin: string,
  args: string[],
  options?: { sudo?: boolean; timeoutMs?: number; input?: string }
): Promise<CmdResult> {
  const useSudo =
    Boolean(options?.sudo) &&
    isLinux() &&
    process.env.OPS_USE_SUDO !== "false" &&
    process.getuid?.() !== 0;

  const finalBin = useSudo ? "sudo" : bin;
  const finalArgs = useSudo ? ["-n", bin, ...args] : args;

  try {
    const { stdout, stderr } = await execFileAsync(finalBin, finalArgs, {
      timeout: options?.timeoutMs ?? 15_000,
      maxBuffer: 4 * 1024 * 1024,
      encoding: "utf8",
    });
    return { stdout: stdout ?? "", stderr: stderr ?? "", code: 0 };
  } catch (err: unknown) {
    const e = err as {
      stdout?: string;
      stderr?: string;
      code?: number | string;
      message?: string;
    };
    const stderr = e.stderr || e.message || "Command failed";
    const code = typeof e.code === "number" ? e.code : 1;
    return {
      stdout: e.stdout ?? "",
      stderr,
      code,
    };
  }
}

export async function runCmdOrThrow(
  bin: string,
  args: string[],
  options?: { sudo?: boolean; timeoutMs?: number }
): Promise<string> {
  const res = await runCmd(bin, args, options);
  if (res.code !== 0) {
    throw new Error(res.stderr.trim() || `${bin} exited with code ${res.code}`);
  }
  return res.stdout;
}
