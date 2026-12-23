// Runs under the system node (spawned by the Electron main process) because node-pty's
// native binary is built for the system node ABI, not Electron's. Speaks JSON lines
// over stdio: commands in, events out.
import * as pty from "node-pty";
import { PTY_DEFAULTS } from "@pi-studio/shared";

interface Command {
  type: "open" | "write" | "resize" | "kill";
  tabId: string;
  cwd?: string;
  args?: string[];
  data?: string;
  cols?: number;
  rows?: number;
}

const tabs = new Map<string, pty.IPty>();

const send = (type: string, tabId: string, payload: unknown): void => {
  process.stdout.write(`${JSON.stringify({ type, tabId, payload })}\n`);
};

const kill = (tabId: string): void => {
  const tab = tabs.get(tabId);
  if (!tab) return;
  tabs.delete(tabId);
  try {
    tab.kill();
  } catch {
    // already dead
  }
};

process.stdin.setEncoding("utf8");
let buffer = "";
process.stdin.on("data", (chunk: string) => {
  buffer += chunk;
  let index: number;
  while ((index = buffer.indexOf("\n")) !== -1) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    let command: Command;
    try {
      command = JSON.parse(line) as Command;
    } catch {
      continue;
    }
    if (command.type === "open") {
      kill(command.tabId);
      const options: pty.IPtyForkOptions = {
        name: PTY_DEFAULTS.TERM_NAME,
        cols: command.cols ?? PTY_DEFAULTS.DEFAULT_COLS,
        rows: command.rows ?? PTY_DEFAULTS.DEFAULT_ROWS,
        cwd: command.cwd ?? process.cwd(),
        env: { ...process.env } as Record<string, string>,
      };
      const args = command.args ?? [];
      const child =
        process.platform === "win32"
          ? pty.spawn("cmd.exe", ["/c", "pi", ...args], options)
          : pty.spawn("pi", args, options);
      child.onData((data) => send("data", command.tabId, data));
      child.onExit(({ exitCode }) => {
        tabs.delete(command.tabId);
        send("exit", command.tabId, exitCode);
      });
      tabs.set(command.tabId, child);
    } else if (command.type === "write") {
      tabs.get(command.tabId)?.write(command.data ?? "");
    } else if (command.type === "resize") {
      try {
        tabs
          .get(command.tabId)
          ?.resize(command.cols ?? PTY_DEFAULTS.RESIZE_FALLBACK_COLS, command.rows ?? PTY_DEFAULTS.RESIZE_FALLBACK_ROWS);
      } catch {
        // gone
      }
    } else if (command.type === "kill") {
      kill(command.tabId);
    }
  }
});
process.stdin.on("end", () => {
  for (const tabId of [...tabs.keys()]) kill(tabId);
  process.exit(0);
});
