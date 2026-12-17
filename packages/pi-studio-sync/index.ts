import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/**
 * Pi Studio ↔ TUI sync bridge.
 *
 * Pi Studio appends a hidden custom_message entry (customType "pi-studio-sync")
 * to the session file after each GUI turn. The TUI only rebuilds its message
 * view from disk on session start/resume, and /resume on the same file
 * (compared by path/inode) is a no-op.
 *
 * Bridge: on each new marker the extension writes a merged copy of the session
 * to a rotating mirror path — the union of the GUI's file (all GUI turns) and
 * the TUI's current file (its own turns), re-chaining TUI-only entries onto the
 * GUI tail — then injects `/resume <mirror>` (the trailing CR submits it).
 * Because each resume targets a fresh path, the TUI always rebuilds from the
 * merged view. TUI → GUI needs no bridge: the GUI watches the original file.
 *
 * pi may load this module twice (and the GUI's SDK session loads it too), so
 * shared state lives on globalThis and the injection guard in a file; only the
 * interactive TUI (mode "tui") injects.
 */
const MARKER_TYPE = "pi-studio-sync";

interface SyncState {
  watcher: fs.FSWatcher | null;
  debounce: NodeJS.Timeout | null;
  seenMarkers: number;
  ctx: { ui: { pasteToEditor(text: string): void } } | null;
  origFile: string | null;
  currentFile: string | null;
  cycle: number;
}
const g = globalThis as { __piStudioSync?: SyncState };
const state: SyncState = (g.__piStudioSync ??= {
  watcher: null,
  debounce: null,
  seenMarkers: 0,
  ctx: null,
  origFile: null,
  currentFile: null,
  cycle: 0,
});

// pi may load this module twice with unshared globals, so the injection
// guard lives in a file instead of memory.
const GUARD_FILE = path.join(os.homedir(), ".pi", "agent", "logs", "pi-studio-sync.guard");

function shouldInject(): boolean {
  try {
    const now = Date.now();
    let prev = 0;
    try {
      prev = Number(fs.readFileSync(GUARD_FILE, "utf8").trim()) || 0;
    } catch {
      prev = 0;
    }
    fs.writeFileSync(GUARD_FILE, String(now));
    return now - prev >= 2500;
  } catch {
    return true;
  }
}

function log(message: string): void {
  try {
    fs.appendFileSync(path.join(os.homedir(), ".pi", "agent", "logs", "pi-studio-sync.log"), `${new Date().toISOString()} [pid ${process.pid}] ${message}\n`);
  } catch {
    // logging is best-effort
  }
}

function readLines(file: string): Array<Record<string, unknown>> {
  const entries: Array<Record<string, unknown>> = [];
  try {
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        entries.push(JSON.parse(trimmed) as Record<string, unknown>);
      } catch {
        // partial trailing line — ignore
      }
    }
  } catch {
    // file missing — treat as empty
  }
  return entries;
}

function countMarkers(entries: Array<Record<string, unknown>>): number {
  let count = 0;
  for (const entry of entries) {
    if (entry.type === "custom_message" && entry.customType === MARKER_TYPE) count += 1;
  }
  return count;
}

/** Union of the GUI file and the TUI's current file, TUI-only entries re-chained. */
function writeMerged(origFile: string, currentFile: string | null, targetFile: string): void {
  const orig = readLines(origFile);
  const current = currentFile ? readLines(currentFile) : [];
  const origIds = new Set(orig.map((entry) => String(entry.id ?? "")));
  const missing = current.filter((entry) => entry.id && !origIds.has(String(entry.id)));
  let parentId = String(orig[orig.length - 1]?.id ?? "");
  const out = [...orig];
  for (const entry of missing) {
    const merged = { ...entry, parentId };
    out.push(merged);
    parentId = String(entry.id);
  }
  fs.writeFileSync(targetFile, `${out.map((entry) => JSON.stringify(entry)).join("\n")}\n`);
}

export default function piStudioSync(pi: ExtensionAPI): void {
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
      state.currentFile = file ?? null;
      if (file && state.origFile === null) state.origFile = file;
      // Only the interactive TUI can receive the /resume injection; the GUI's
      // own SDK session loads this extension too and must stay silent.
      state.ctx = ctx.ui && ctx.mode === "tui" ? ctx : null;
      log(`session_start file=${file ?? "none"} mode=${ctx.mode} injectable=${Boolean(state.ctx)}`);
      // Watch the GUI's original file: markers and TUI turns both land there.
      const watchTarget = state.origFile ?? file;
      if (!watchTarget || !fs.existsSync(watchTarget)) return;
      state.seenMarkers = countMarkers(readLines(watchTarget));
      state.watcher?.close();
      state.watcher = fs.watch(watchTarget, { persistent: false }, () => {
        if (state.debounce) clearTimeout(state.debounce);
        state.debounce = setTimeout(() => {
          const orig = state.origFile;
          if (!orig || !fs.existsSync(orig)) return;
          const entries = readLines(orig);
          const count = countMarkers(entries);
          if (count <= state.seenMarkers) return;
          state.seenMarkers = count;
          if (!state.ctx) return;
          if (!shouldInject()) return;
          const base = path.basename(orig);
          const dir = path.dirname(orig);
          state.cycle += 1;
          const target = path.join(dir, `pi-studio-mirror-${base}.${state.cycle}`);
          try {
            writeMerged(orig, state.currentFile, target);
            log(`marker count ${count} → inject /resume ${target}`);
            state.ctx.ui.pasteToEditor(`/resume ${target.replaceAll("\\", "/")}\r`);
          } catch (err) {
            log(`inject failed: ${String(err)}`);
          }
        }, 500);
      });
    },
  );

  pi.on("session_shutdown", async () => {
    if (state.debounce) clearTimeout(state.debounce);
    state.debounce = null;
    state.watcher?.close();
    state.watcher = null;
    try {
      const current = state.currentFile ?? state.origFile;
      if (current) {
        const dir = path.dirname(current);
        const prefix = state.origFile ? `pi-studio-mirror-${path.basename(state.origFile)}` : `pi-studio-mirror-${path.basename(current)}`;
        for (const name of fs.readdirSync(dir)) {
          if (name.startsWith(prefix)) fs.unlinkSync(path.join(dir, name));
        }
      }
    } catch {
      // mirror cleanup is best-effort
    }
  });
}