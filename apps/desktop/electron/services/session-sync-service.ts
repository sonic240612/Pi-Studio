import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { extractMessageText, SYNC_PROTOCOL, type PromptResult } from "@pi-studio/shared";
import { existsSync, watch as fsWatch, type FSWatcher } from "node:fs";
import { PI_LIMITS } from "../constants/limits.js";
import { refreshFinalizedContext } from "./pi-sdk.js";

/**
 * Coordinates two-way session file synchronization between Pi Studio GUI and
 * embedded/external terminal TUI processes.
 */
export class SessionSyncService {
  private syncMarkerUserIds = new Map<string, string[]>();
  private guiTurnMessages = new Map<string, unknown[]>();
  private sessionWatcher: FSWatcher | null = null;
  private watchDebounce: NodeJS.Timeout | null = null;
  private watchedFile: string | null = null;

  /** Watch a session jsonl file so external (TUI) writes trigger GUI refresh. */
  watchSession(session: AgentSession | null, onChange: () => void): void {
    const file = session?.sessionFile;
    if (!file || !existsSync(file)) return;
    if (this.watchedFile === file && this.sessionWatcher) return;
    this.sessionWatcher?.close();
    this.watchedFile = file;
    this.sessionWatcher = fsWatch(file, { persistent: false }, () => {
      if (this.watchDebounce) clearTimeout(this.watchDebounce);
      this.watchDebounce = setTimeout(() => onChange(), PI_LIMITS.WATCH_DEBOUNCE_MS);
    });
  }

  /** Writes a payload-based user sync marker so TUI replays the user bubble immediately. */
  writeGuiUserMarker(session: AgentSession, content: unknown): void {
    const text = extractMessageText(content, { joiner: "\n", trim: true });
    if (!text) return;
    try {
      session.sessionManager.appendCustomMessageEntry(
        SYNC_PROTOCOL.MARKER_TYPE,
        SYNC_PROTOCOL.MARKER_CONTENT,
        false,
        { source: "gui", stage: "user", text },
      );
    } catch {
      // best effort
    }
  }

  /** Accumulates assistant messages emitted during a GUI turn for flushTurnMarker. */
  recordGuiAssistantMessage(sessionId: string, message: unknown): void {
    const list = this.guiTurnMessages.get(sessionId) ?? [];
    list.push(message);
    this.guiTurnMessages.set(sessionId, list);
  }

  /** Writes the end-of-run turn marker with accumulated assistant texts. */
  flushTurnMarker(session: AgentSession): void {
    const messages = this.guiTurnMessages.get(session.sessionId) ?? [];
    this.guiTurnMessages.delete(session.sessionId);
    const assistants = messages
      .map((m) => extractMessageText((m as { content?: unknown }).content, { joiner: "\n", trim: true }))
      .filter((t) => t !== "");
    try {
      session.sessionManager.appendCustomMessageEntry(
        SYNC_PROTOCOL.MARKER_TYPE,
        SYNC_PROTOCOL.MARKER_CONTENT,
        false,
        { source: "gui", stage: "turn", assistants },
      );
    } catch {
      // best effort
    }
  }

  /** Legacy id-based marker append (retained for protocol compatibility). */
  appendIdMarker(session: AgentSession, stage: "user" | "turn" = "turn"): void {
    const manager = session.sessionManager;
    const entries = manager.getEntries();
    const leafId = manager.getLeafId();
    let ids: string[] = [];
    if (stage === "user") {
      ids = leafId ? [leafId] : [];
      this.syncMarkerUserIds.set(session.sessionId, ids);
    } else {
      const prev = this.syncMarkerUserIds.get(session.sessionId) ?? [];
      const startIdx = prev.length > 0 ? entries.findIndex((entry) => entry.id === prev[0]) : -1;
      const endIdx = leafId ? entries.findIndex((entry) => entry.id === leafId) : -1;
      if (startIdx >= 0 && endIdx >= startIdx) {
        ids = entries.slice(startIdx, endIdx + 1).map((entry) => entry.id);
      } else if (leafId && endIdx >= 0) {
        ids = [leafId];
      }
    }
    manager.appendCustomMessageEntry(SYNC_PROTOCOL.MARKER_TYPE, SYNC_PROTOCOL.MARKER_CONTENT, false, {
      source: "gui",
      ids,
    });
  }

  /**
   * Re-reads the session file into the managed session and linearizes parent chains
   * so interleaved external (TUI) appends join the GUI agent's context.
   */
  resyncFromFile(session: AgentSession | null): PromptResult {
    if (!session) return { ok: false, error: "Session not open" };
    if (session.isStreaming) return { ok: false, error: "Session is streaming" };
    const file = session.sessionFile;
    if (!file || !existsSync(file)) return { ok: false, error: "No session file" };
    try {
      const manager = session.sessionManager;
      manager.setSessionFile(file);
      let prevId: string | null = null;
      for (const entry of manager.getEntries()) {
        const target = entry as { parentId: string | null };
        target.parentId = prevId;
        prevId = entry.id;
      }
      refreshFinalizedContext(session);
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
      console.error("[pi-studio] resync failed:", message);
      return { ok: false, error: message };
    }
  }
}
