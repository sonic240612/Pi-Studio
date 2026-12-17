import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app } from "electron";

const serviceDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Embedded pi CLI TUI tabs. node-pty is native code built for the system node ABI,
 * while the Electron main process runs a different ABI, so the pty lives in a small
 * helper process (system node) speaking JSON lines over stdio.
 */
interface HelperCommand {
  type: "open" | "write" | "resize" | "kill";
  tabId: string;
  cwd?: string;
  args?: string[];
  data?: string;
  cols?: number;
  rows?: number;
}

export class TerminalService {
  private helper: ChildProcessWithoutNullStreams | null = null;
  private emit: (tabId: string, event: string, payload: unknown) => void = () => {};
  private buffer = "";

  bindEmit(listener: (tabId: string, event: string, payload: unknown) => void): void {
    this.emit = listener;
  }

  private ensureHelper(): ChildProcessWithoutNullStreams | null {
    if (this.helper && this.helper.exitCode === null) return this.helper;
    // pty-helper.js compiles to the dist-electron root (electron/pty-helper.ts).
    const helperPath = app.isPackaged
      ? path.join(process.resourcesPath, "app.asar.unpacked", "dist-electron", "pty-helper.js")
      : path.join(serviceDir, "..", "pty-helper.js");
    const child = spawn(process.env.PI_STUDIO_NODE ?? "node", [helperPath], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    child.stdout.on("data", (chunk: Buffer) => {
      this.buffer += chunk.toString();
      let index: number;
      while ((index = this.buffer.indexOf("\n")) !== -1) {
        const line = this.buffer.slice(0, index).trim();
        this.buffer = this.buffer.slice(index + 1);
        if (!line) continue;
        try {
          const message = JSON.parse(line) as { type?: string; tabId?: string; payload?: unknown };
          if (message.type === "data" && message.tabId) this.emit(message.tabId, "data", message.payload ?? "");
          if (message.type === "exit" && message.tabId) this.emit(message.tabId, "exit", message.payload ?? 0);
          if (message.type === "error") this.emit("*", "error", message.payload ?? "");
        } catch {
          // malformed line; ignore
        }
      }
    });
    child.on("error", (err) => {
      console.error("[pi-studio] pty helper spawn error:", String(err));
    });
    child.stderr.on("data", (chunk: Buffer) => {
      console.error("[pi-studio] pty helper:", chunk.toString().slice(0, 400));
    });
    console.log("[pi-studio] pty helper spawned:", helperPath);
    child.on("close", () => {
      this.helper = null;
    });
    this.helper = child;
    return child;
  }

  private send(command: HelperCommand): void {
    const helper = this.ensureHelper();
    if (!helper) return;
    helper.stdin.write(`${JSON.stringify(command)}\n`);
  }

  open(tabId: string, cwd: string, args: string[]): void {
    this.send({ type: "open", tabId, cwd, args });
  }

  write(tabId: string, data: string): void {
    this.send({ type: "write", tabId, data });
  }

  resize(tabId: string, cols: number, rows: number): void {
    this.send({ type: "resize", tabId, cols, rows });
  }

  kill(tabId: string): void {
    this.send({ type: "kill", tabId });
  }

  killAll(): void {
    const helper = this.helper;
    if (!helper) return;
    try {
      helper.stdin.end();
    } catch {
      // already closed
    }
    this.helper = null;
  }
}