import { spawn } from "node:child_process";

export interface CommandOptions {
  cwd?: string;
  timeoutMs?: number;
  captureStderr?: boolean;
  windowsVerbatimArguments?: boolean;
}

export interface CommandResult {
  code: number | null;
  output: string;
}

/**
 * Cross-platform CLI command runner (unifies Windows cmd.exe / POSIX spawn boilerplate).
 */
export function runCommand(command: string, args: string[], options: CommandOptions = {}): Promise<CommandResult> {
  const { cwd, timeoutMs, captureStderr = true, windowsVerbatimArguments = false } = options;
  return new Promise((resolve) => {
    const spawnOpts = {
      cwd,
      stdio: "pipe" as const,
      ...(process.platform === "win32" ? { windowsVerbatimArguments } : {}),
    };
    const child =
      process.platform === "win32"
        ? spawn("cmd.exe", ["/c", command, ...args], spawnOpts)
        : spawn(command, args, spawnOpts);

    let output = "";
    const timer = timeoutMs ? setTimeout(() => child.kill(), timeoutMs) : null;

    child.stdout?.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    if (captureStderr) {
      child.stderr?.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });
    }
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code, output });
    });
    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      resolve({ code: -1, output: `${output}\nspawn error: ${String(err)}` });
    });
  });
}
