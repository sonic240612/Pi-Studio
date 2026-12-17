import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Component } from "@earendil-works/pi-tui";
import type { CustomMessage, ExtensionAPI } from "@earendil-works/pi-coding-agent";

/**
 * Pi Studio ↔ TUI real-time bridge (Telegram-style).
 *
 * Both UIs write to the same session file. Pi Studio appends a hidden
 * "pi-studio-sync" marker after the user message and after each GUI turn;
 * this extension watches the file and, when a marker closes a batch, replays
 * the batch's user/assistant messages into the TUI session via
 * pi.sendMessage (custom messages render immediately in the TUI and join its
 * context). The TUI's own native turns need no bridge: Pi Studio watches the
 * file and refreshes its chat view.
 *
 * pi may load this module twice (and the GUI's SDK session loads it too), so
 * shared state lives on globalThis and the work guard in a file; only the
 * interactive TUI (mode "tui") injects.
 */
const MARKER_TYPE = "pi-studio-sync";
const GUI_USER_TYPE = "pi-studio-gui-user";
const GUI_ASSISTANT_TYPE = "pi-studio-gui-assistant";

interface SyncState {
  watcher: fs.FSWatcher | null;
  debounce: NodeJS.Timeout | null;
  processedLines: number;
  buffer: Array<Record<string, unknown>>;
  ctx: {
    ui: { pasteToEditor(text: string): void };
    sendMessage(message: { customType: string; content: string; display: boolean; details?: unknown }): Promise<unknown>;
  } | null;
  api: { sendMessage(message: { customType: string; content: string; display: boolean; details?: unknown }): Promise<unknown> } | null;
  origFile: string | null;
  guardWritten: number;
}
const g = globalThis as { __piStudioSync?: SyncState };
const state: SyncState = (g.__piStudioSync ??= {
  watcher: null,
  debounce: null,
  processedLines: 0,
  buffer: [],
  ctx: null,
  origFile: null,
  guardWritten: 0,
});

function log(message: string): void {
  try {
    fs.appendFileSync(path.join(os.homedir(), ".pi", "agent", "logs", "pi-studio-sync.log"), `${new Date().toISOString()} [pid ${process.pid}] ${message}\n`);
  } catch {
    // logging is best-effort
  }
}

type Block = { type?: string; text?: string; name?: string; content?: unknown };

function blockText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return (content as Block[])
      .filter((block) => block.type === "text" && typeof block.text === "string")
      .map((block) => block.text as string)
      .join("\n");
  }
  return "";
}

/** East-Asian wide chars occupy two columns; wrapping by code units overflows. */
function charWidth(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0;
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x20000 && cp <= 0x2fffd) ||
    (cp >= 0x30000 && cp <= 0x3fffd)
  ) {
    return 2;
  }
  return 1;
}

function wrapLine(line: string, width: number): string[] {
  const out: string[] = [];
  let cur = "";
  let w = 0;
  for (const ch of line) {
    const cw = charWidth(ch);
    if (w + cw > width && cur) {
      out.push(cur);
      cur = "";
      w = 0;
    }
    cur += ch;
    w += cw;
  }
  out.push(cur);
  return out;
}

class GuiBubble implements Component {
  constructor(
    private readonly label: string,
    private readonly lines: string[],
  ) {}

  render(width: number): string[] {
    const out: string[] = [this.label];
    for (const line of this.lines.split("\n")) {
      // wrap by visible width (CJK = 2 columns) so narrow panes never overflow
      out.push(...wrapLine(line, Math.max(8, width)));
    }
    return out;
  }

  invalidate(): void {}
}

export default function piStudioSync(pi: ExtensionAPI): void {
  pi.registerMessageRenderer(GUI_USER_TYPE, (message: CustomMessage, _options: unknown, theme: { fg(color: string, text: string): string }) => {
    return new GuiBubble(theme.fg("accent", "Pi Studio · 사용자"), String(message.content ?? ""));
  });
  pi.registerMessageRenderer(GUI_ASSISTANT_TYPE, (message: CustomMessage, _options: unknown, theme: { fg(color: string, text: string): string }) => {
    return new GuiBubble(theme.fg("success", "Pi Studio · 어시스턴트"), String(message.content ?? ""));
  });

  const flush = (ids: Set<string>): void => {
    // Only replay the entries this GUI turn added (marker carries their ids);
    // the TUI's own turns already render natively and must not be duplicated.
    const batch = state.buffer.filter((entry) => ids.has(String(entry.id ?? "")));
    state.buffer = [];
    if (!state.ctx || batch.length === 0) return;
    void (async () => {
      for (const entry of batch) {
        const message = entry.message as { role?: string; content?: unknown } | undefined;
        if (!message) continue;
        if (message.role === "user") {
          const text = blockText(message.content).trim();
          if (!text) continue;
          await state.ctx.sendMessage({ customType: GUI_USER_TYPE, content: text, display: true, details: { source: "pi-studio" } });
        } else if (message.role === "assistant") {
          const blocks = Array.isArray(message.content) ? (message.content as Block[]) : [];
          const parts: string[] = [];
          for (const block of blocks) {
            if (block.type === "text" && block.text) parts.push(block.text);
            else if (block.type === "toolCall" && block.name) parts.push(`🔧 ${block.name}`);
          }
          const text = parts.join("\n").trim();
          if (!text) continue;
          await state.ctx.sendMessage({ customType: GUI_ASSISTANT_TYPE, content: text, display: true, details: { source: "pi-studio" } });
        }
      }
      log(`flushed ${batch.length} entries into TUI session`);
    })().catch((err: unknown) => log(`flush failed: ${String(err)}`));
  };

  const scan = (file: string): void => {
    let lines: string[];
    try {
      lines = fs.readFileSync(file, "utf8").split("\n");
    } catch {
      return;
    }
    for (let i = state.processedLines; i < lines.length; i += 1) {
      const trimmed = lines[i].trim();
      if (!trimmed) continue;
      let entry: Record<string, unknown>;
      try {
        entry = JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        state.processedLines = i + 1;
        continue;
      }
      if (entry.type === "custom_message" && entry.customType === MARKER_TYPE) {
        state.processedLines = i + 1;
        const details = entry.details as { ids?: string[] } | undefined;
        flush(new Set(details?.ids ?? []));
        continue;
      }
      state.buffer.push(entry);
      state.processedLines = i + 1;
    }
  };

  pi.on(
    "session_start",
    async (
      _event: unknown,
      ctx: {
        sessionManager?: { getSessionFile(): string | undefined };
        ui?: { pasteToEditor(text: string): void };
        mode?: string;
      },
    ) => {
      const file = ctx?.sessionManager?.getSessionFile?.();
      if (file && state.origFile === null) state.origFile = file;
      state.ctx = ctx.ui && ctx.mode === "tui" ? { ui: ctx.ui, sendMessage: (message) => pi.sendMessage(message) } : null;
      state.api = { sendMessage: (message) => pi.sendMessage(message) };
      log(`session_start file=${file ?? "none"} mode=${ctx.mode} injectable=${Boolean(state.ctx)}`);
      const watchTarget = state.origFile ?? file;
      if (!watchTarget || !fs.existsSync(watchTarget)) return;
      state.processedLines = fs.readFileSync(watchTarget, "utf8").split("\n").length;
      state.buffer = [];
      state.watcher?.close();
      state.watcher = fs.watch(watchTarget, { persistent: false }, () => {
        if (state.debounce) clearTimeout(state.debounce);
        state.debounce = setTimeout(() => scan(state.origFile ?? watchTarget), 300);
      });
    },
  );

  pi.on("session_shutdown", async () => {
    if (state.debounce) clearTimeout(state.debounce);
    state.debounce = null;
    state.watcher?.close();
    state.watcher = null;
  });
}
