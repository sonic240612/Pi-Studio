// The pi SDK is loaded from the user's global install (see pi-sdk.ts) so the
// GUI follows the same pi they run in the terminal, not the copy hoisted
// into pi-gui's own node_modules. Types only here; values come via this.sdk().
import type {
  AgentSession,
  AgentSessionEvent,
  ExtensionFactory,
  InlineExtension,
  ModelRuntime,
  SessionManager,
} from "@earendil-works/pi-coding-agent";
import { loadPiSdk, type PiSdk } from "./pi-sdk.js";
import { matchesKey, type KeyId } from "@earendil-works/pi-tui";
import type {
  Attachment,
  CreateSessionResult,
  ExtUiRequest,
  ModelOption,
  PromptResult,
  SavedSessionInfo,
  SessionMeta,
} from "@pi-studio/shared";
import fs from "node:fs/promises";
import { existsSync, readFileSync, watch as fsWatch, type FSWatcher } from "node:fs";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import type { SkillService } from "./skill-service.js";
import { pathToFileURL } from "node:url";

interface BuiltinFactories {
  entries: InlineExtension[];
}

/** Plain text of a message content (string or content blocks). */
function messagePlainText(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content
    .filter((b): b is { type: string; text?: string } => typeof b === "object" && b !== null)
    .filter((b) => b.type === "text")
    .map((b) => b.text ?? "")
    .join("\n")
    .trim();
}

let builtinFactoriesPromise: Promise<BuiltinFactories> | null = null;

async function loadBuiltinFactories(): Promise<BuiltinFactories> {
  if (!builtinFactoriesPromise) {
    builtinFactoriesPromise = (async () => {
      const pkgDir = (await loadPiSdk()).getPackageDir();
      const mcpMod = (await import(
        pathToFileURL(path.join(pkgDir, "dist/extensions/mcp/index.js")).href,
      )) as { default: ExtensionFactory };
      const tsMod = (await import(
        pathToFileURL(path.join(pkgDir, "dist/extensions/tool-search/index.js")).href,
      )) as { default: ExtensionFactory };
      const codemodeMod = (await import(
        pathToFileURL(path.join(pkgDir, "dist/extensions/codemode/index.js")).href,
      )) as { default: ExtensionFactory };
      return {
        entries: [
          { name: "mcp", factory: mcpMod.default, builtin: true },
          { name: "tool-search", factory: tsMod.default, builtin: true },
          { name: "codemode", factory: codemodeMod.default, builtin: true },
        ] as InlineExtension[],
      };
    })();
  }
  return builtinFactoriesPromise;
}

interface Managed {
  session: AgentSession;
  cwd: string;
}

/**
 * Hosts multiple concurrent pi AgentSessions in the Electron main process.
 * Each managed session owns its AgentSession + event subscription; events are
 * forwarded to the renderer tagged with the session id.
 */
export class PiService {
  private hub = new Map<string, Managed>();
  private busy = new Map<string, boolean>();
  private runtime: ModelRuntime | null = null;
  private listeners = new Set<(sessionId: string, event: AgentSessionEvent) => void>();
  private noticeListeners = new Set<(sessionId: string, message: string, type: string) => void>();
  private customListeners = new Set<(sessionId: string, lines: string[] | null) => void>();
  private uiListeners = new Set<(sessionId: string, payload: ExtUiRequest) => void>();
  private pendingUi = new Map<string, { sessionId: string; resolve: (value: unknown) => void }>();
  private uiCounter = 0;
  private activeCustom: {
    sessionId: string;
    comp: { render(width: number): string[]; handleInput(data: string): void; dispose?(): void };
  } | null = null;
  /** Per-session enabled global skill names; absent means "all enabled". */
  private skillProfiles = new Map<string, Set<string>>();

  constructor(private skills: SkillService) {}

  onNotice(listener: (sessionId: string, message: string, type: string) => void): () => void {
    this.noticeListeners.add(listener);
    return () => {
      this.noticeListeners.delete(listener);
    };
  }

  onExtCustom(listener: (sessionId: string, lines: string[] | null) => void): () => void {
    this.customListeners.add(listener);
    return () => {
      this.customListeners.delete(listener);
    };
  }

  onUiRequest(listener: (sessionId: string, payload: ExtUiRequest) => void): () => void {
    this.uiListeners.add(listener);
    return () => {
      this.uiListeners.delete(listener);
    };
  }

  /** Resolve a pending in-GUI extension UI request (select/confirm/input/editor). */
  answerUi(sessionId: string, id: string, value: unknown): void {
    const entry = this.pendingUi.get(id);
    if (!entry || entry.sessionId !== sessionId) return;
    this.pendingUi.delete(id);
    entry.resolve(value);
  }

  private requestUi<T>(sessionId: string, request: Omit<ExtUiRequest, "id" | "sessionId">): Promise<T> {
    const id = `ext-ui-${++this.uiCounter}`;
    return new Promise<T>((resolve) => {
      this.pendingUi.set(id, { sessionId, resolve: resolve as (value: unknown) => void });
      for (const listener of this.uiListeners) listener(sessionId, { id, sessionId, ...request });
    });
  }

  private renderCustomLines(comp: { render(width: number): string[] }): string[] {
    try {
      return comp.render(100).map((line) => line.replace(/\x1b\[[0-9;]*m/g, ""));
    } catch {
      return [];
    }
  }

  private pushCustom(sessionId: string, lines: string[] | null): void {
    for (const listener of this.customListeners) listener(sessionId, lines);
  }

  async extCustomKey(sessionId: string, key: string): Promise<void> {
    const active = this.activeCustom;
    if (!active || active.sessionId !== sessionId) return;
    try {
      active.comp.handleInput(key);
      // done() may have resolved the overlay inside handleInput; only re-push if still active.
      if (this.activeCustom?.sessionId === sessionId && this.activeCustom?.comp === active.comp) {
        this.pushCustom(sessionId, this.renderCustomLines(active.comp));
      }
    } catch {
      this.activeCustom = null;
      this.pushCustom(sessionId, null);
    }
  }

  async slashArgCompletions(
    sessionId: string,
    cmdName: string,
    prefix: string,
  ): Promise<Array<{ name: string; description: string }>> {
    const managed = this.hub.get(sessionId);
    if (!managed) return [];
    for (const command of managed.session.extensionRunner.getRegisteredCommands()) {
      if (command.name !== cmdName && command.invocationName !== cmdName) continue;
      if (!command.getArgumentCompletions) return [];
      try {
        const items = await command.getArgumentCompletions(prefix);
        return (items ?? [])
          .slice(0, 50)
          .map((item) => ({ name: item.value, description: item.description ?? item.label }))
          .filter((item) => item.name);
      } catch {
        return [];
      }
    }
    return [];
  }

  onEvent(listener: (sessionId: string, event: AgentSessionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private async sdk(): Promise<PiSdk> {
    return loadPiSdk();
  }

  private async getRuntime(): Promise<ModelRuntime> {
    if (!this.runtime) this.runtime = await (await this.sdk()).ModelRuntime.create();
    return this.runtime;
  }

  private async resolveModel(modelSpec?: string) {
    if (!modelSpec) return undefined;
    const slash = modelSpec.indexOf("/");
    if (slash <= 0) return undefined;
    const runtime = await this.getRuntime();
    return runtime.getModel(modelSpec.slice(0, slash), modelSpec.slice(slash + 1));
  }

  private async makeSession(cwd: string, manager: SessionManager, modelSpec?: string): Promise<CreateSessionResult> {
    const sdk = await this.sdk();
    try {
      const sessionId = manager.getSessionId();
      const stored = await this.skills.getProfile(sessionId);
      if (stored) this.skillProfiles.set(sessionId, new Set(stored));
      const storeDir = this.skills.storeDir;
      const builtins = await loadBuiltinFactories();
      const loader = new sdk.DefaultResourceLoader({
        cwd,
        agentDir: sdk.getAgentDir(),
        extensionFactories: builtins.entries,
        skillsOverride: (current) => {
          const enabled = this.skillProfiles.get(sessionId);
          if (!enabled) return { skills: current.skills, diagnostics: current.diagnostics };
          return {
            skills: current.skills.filter(
              (skill) => !skill.baseDir.startsWith(storeDir) || enabled.has(skill.name),
            ),
            diagnostics: current.diagnostics,
          };
        },
      });
      await loader.reload();
      const model = await this.resolveModel(modelSpec);
      if (modelSpec && !model) {
        // Never silently fall back to a different model than the one requested.
        return { ok: false, error: `Model not found: ${modelSpec}` };
      }
      const { session } = await sdk.createAgentSession({ cwd, resourceLoader: loader, sessionManager: manager, model });
      // Bridge extension UI (notify/select/confirm/input) to in-GUI modals and toasts.
      const uiContext = {
        select: (title: string, options: string[]): Promise<string | undefined> =>
          this.requestUi<string | undefined>(session.sessionId, { kind: "select", title, options }),
        confirm: (title: string, message: string): Promise<boolean> =>
          this.requestUi<boolean>(session.sessionId, { kind: "confirm", title, message }),
        input: (title: string, placeholder?: string): Promise<string | undefined> =>
          this.requestUi<string | undefined>(session.sessionId, { kind: "input", title, placeholder }),
        editor: (title: string, prefill?: string): Promise<string | undefined> =>
          this.requestUi<string | undefined>(session.sessionId, { kind: "editor", title, placeholder: prefill }),
        notify: (message: string, type?: "info" | "warning" | "error"): void => {
          for (const listener of this.noticeListeners) listener(session.sessionId, message, type ?? "info");
        },
        onTerminalInput: () => () => {},
        setStatus: () => {},
        setWorkingMessage: () => {},
        setWorkingVisible: () => {},
        setWorkingIndicator: () => {},
        setHiddenThinkingLabel: () => {},
        setWidget: () => {},
        setFooter: () => {},
        setHeader: () => {},
        setTitle: () => {},
        custom: <T>(
          factory: (
            tui: unknown,
            theme: unknown,
            keybindings: unknown,
            done: (result: T) => void,
          ) =>
            | Promise<{
                render(width: number): string[];
                handleInput(data: string): void;
                dispose?(): void;
              }>
            | {
                render(width: number): string[];
                handleInput(data: string): void;
                dispose?(): void;
              },
        ): Promise<T> =>
          new Promise<T>((resolve) => {
            void (async () => {
              const tui = {
                getShowHardwareCursor: () => true,
                setShowHardwareCursor: () => {},
                requestRender: () => {},
                terminal: { columns: 100, rows: 30 },
              };
              const theme = {
                fg: (_color: string, text: string) => text,
                bg: (_color: string, text: string) => text,
              };
              const keybindings = {
                matches: (data: string, action: string): boolean => {
                  const map: Record<string, string> = {
                    up: "up",
                    down: "down",
                    left: "left",
                    right: "right",
                    confirm: "enter",
                    submit: "enter",
                    selectConfirm: "enter",
                    cancel: "escape",
                    home: "home",
                    end: "end",
                    backspace: "backspace",
                    delete: "delete",
                    tab: "tab",
                    space: "space",
                  };
                  const keyId = (map[action] ?? action) as KeyId;
                  try {
                    return matchesKey(data, keyId);
                  } catch {
                    return data === action || data.toLowerCase() === action.toLowerCase();
                  }
                },
                hint: (action: string): string => {
                  const map: Record<string, string> = { confirm: "Enter", cancel: "Esc", up: "↑", down: "↓", submit: "Enter" };
                  return map[action] ?? action;
                },
                navigationHint: () => "↑/↓",
                getKeys: () => [],
              };
              let settled = false;
              const done = (result: T): void => {
                if (settled) return;
                settled = true;
                this.activeCustom = null;
                this.pushCustom(session.sessionId, null);
                resolve(result);
              };
              try {
                const comp = await factory(tui, theme, keybindings, done);
                this.activeCustom = { sessionId: session.sessionId, comp };
                this.pushCustom(session.sessionId, this.renderCustomLines(comp));
              } catch {
                done(undefined as T);
              }
            })();
          }),
        pasteToEditor: () => {},
        setEditorText: () => {},
        getEditorText: () => "",
        addAutocompleteProvider: () => {},
        setEditorComponent: () => {},
        getEditorComponent: () => undefined,
        getAllThemes: () => ({ names: [], themes: [] }),
        getTheme: () => undefined,
        setTheme: () => ({ success: false }),
        getToolsExpanded: () => false,
        setToolsExpanded: () => {},
      } as unknown as import("@earendil-works/pi-coding-agent").ExtensionUIContext;
      // Bind extensions so session_start fires (MCP servers connect, extensions activate).
      await session.bindExtensions({
        mode: "rpc",
        uiContext,
        abortHandler: () => {
          void session.abort();
        },
        onError: (err) => {
          console.error("[pi-studio] extension error:", err);
        },
      });
      session.subscribe((event) => {
        if (event.type === "agent_start") this.busy.set(session.sessionId, true);
        if (event.type === "agent_settled") {
          this.busy.set(session.sessionId, false);
          // Turn marker straight from the run lifecycle: the renderer's busy flag
          // flickers on fast turns and would drop the marker entirely.
          this.flushTurnMarker(session);
        }
        if (event.type === "message_end") {
          const message = event.message as { role?: string; content?: unknown };
          if (message.role === "user") {
            // User marker carries the text itself: id-based markers broke whenever
            // another extension's entries (e.g. pi-goal-live-tails) landed between
            // the user message and the marker write.
            const text = messagePlainText(message.content);
            if (text) {
              try {
                session.sessionManager.appendCustomMessageEntry("pi-studio-sync", "sync", false, {
                  source: "gui",
                  stage: "user",
                  text,
                });
              } catch {
                // best effort
              }
            }
          } else if (message.role === "assistant") {
            const list = this.guiTurnMessages.get(session.sessionId) ?? [];
            list.push(message);
            this.guiTurnMessages.set(session.sessionId, list);
          }
        }
        for (const listener of this.listeners) listener(session.sessionId, event);
      });
      this.hub.set(session.sessionId, { session, cwd });
      this.busy.set(session.sessionId, false);
      this.rememberSession(session.sessionFile);
      console.log(`[pi-studio] session up id=${session.sessionId} cwd=${cwd} model=${session.model?.id ?? "?"}`);
      return { ok: true, meta: this.meta(session.sessionId) };
    } catch (err) {
      const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
      console.error("[pi-studio] session create failed:", message);
      return { ok: false, error: message };
    }
  }

  private meta(sessionId: string): SessionMeta | undefined {
    const managed = this.hub.get(sessionId);
    if (!managed) return undefined;
    const { session } = managed;
    return {
      sessionId: session.sessionId,
      name: session.sessionName,
      cwd: managed.cwd,
      path: session.sessionFile,
      providerId: session.model?.provider,
      modelId: session.model?.id,
      modelName: session.model?.name,
      thinking: session.thinkingLevel,
      busy: this.busy.get(sessionId) ?? false,
      messageCount: session.messages.length,
    };
  }

  getSessions(): SessionMeta[] {
    return [...this.hub.keys()].map((id) => this.meta(id)).filter((m): m is SessionMeta => m !== undefined);
  }

  /** The user's settings.json default (defaultProvider/defaultModel), if both set. */
  private async defaultModelSpec(): Promise<string | undefined> {
    try {
      const json = JSON.parse(await fs.readFile(path.join((await this.sdk()).getAgentDir(), "settings.json"), "utf8")) as {
        defaultProvider?: unknown;
        defaultModel?: unknown;
      };
      if (typeof json.defaultProvider === "string" && typeof json.defaultModel === "string" && json.defaultProvider && json.defaultModel) {
        return `${json.defaultProvider}/${json.defaultModel}`;
      }
    } catch {
      // no settings file yet: fall through to the caller's spec / SDK default
    }
    return undefined;
  }

  async createSession(cwd?: string, modelSpec?: string): Promise<CreateSessionResult> {
    const dir = cwd ?? os.homedir();
    // GUI settings win over the PI_GUI_MODEL env preset; a stale settings
    // default (e.g. a model that no longer exists under its provider) falls
    // back to the env spec instead of failing the session.
    let spec = (await this.defaultModelSpec()) ?? modelSpec;
    if (spec && spec !== modelSpec && !(await this.resolveModel(spec))) spec = modelSpec;
    const manager = (await this.sdk()).SessionManager.create(dir);
    // A fresh SessionManager only assigns the session file path; the header
    // is not written until the first entry is appended. Flush it now so the
    // new project/session shows up in the saved list immediately.
    const filePath = (manager as unknown as { sessionFile?: string }).sessionFile;
    if (filePath && !existsSync(filePath)) {
      const flush = (manager as unknown as { _rewriteFile?: unknown })._rewriteFile;
      if (typeof flush === "function") (flush as () => void).call(manager);
    }
    return this.makeSession(dir, manager, spec);
  }

  async openSession(sessionPath: string): Promise<CreateSessionResult> {
    try {
      const manager = (await this.sdk()).SessionManager.open(sessionPath);
      return this.makeSession(manager.getCwd(), manager);
    } catch (err) {
      const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
      return { ok: false, error: message };
    }
  }

  async continueSession(cwd: string): Promise<CreateSessionResult> {
    return this.makeSession(cwd, (await this.sdk()).SessionManager.continueRecent(cwd));
  }

  private configFilePath(): string {
    return path.join(process.env.USERPROFILE ?? os.homedir(), ".pi-studio", "config.json");
  }

  private lastSessionPath: string | null = null;
  private lastSessionLoaded: Promise<void> | null = null;

  private loadLastSession(): Promise<void> {
    this.lastSessionLoaded ??= fs
      .readFile(this.configFilePath(), "utf8")
      .then((raw) => {
        const parsed = JSON.parse(raw) as { lastSession?: unknown };
        this.lastSessionPath = typeof parsed.lastSession === "string" ? parsed.lastSession : null;
      })
      .catch(() => {
        this.lastSessionPath = null;
      });
    return this.lastSessionLoaded;
  }

  /** Persist the most recently used session path so the next launch reopens it. */
  private rememberSession(sessionPath: string | undefined): void {
    if (!sessionPath) return;
    this.lastSessionPath = sessionPath;
    void fs
      .readFile(this.configFilePath(), "utf8")
      .then((raw) => JSON.parse(raw) as Record<string, unknown>)
      .catch(() => ({}) as Record<string, unknown>)
      .then((current) =>
        fs.writeFile(this.configFilePath(), JSON.stringify({ ...current, lastSession: sessionPath }, null, 2)),
      )
      .catch(() => undefined);
  }

  /** Reopen the most recently used session; fall back to a fresh session on first run. */
  async restore(modelSpec?: string): Promise<CreateSessionResult> {
    await this.loadLastSession();
    if (this.lastSessionPath && existsSync(this.lastSessionPath)) {
      const result = await this.openSession(this.lastSessionPath);
      if (result.ok) return result;
    }
    return this.createSession(undefined, modelSpec);
  }

  async listSavedSessions(cwd?: string): Promise<SavedSessionInfo[]> {
    const sdk = await this.sdk();
    const infos = cwd ? await sdk.SessionManager.list(cwd) : await sdk.SessionManager.listAll();
    return infos
      .slice()
      .sort((a, b) => b.modified.getTime() - a.modified.getTime())
      .slice(0, 50)
      .map((info) => ({
        path: info.path,
        id: info.id,
        cwd: info.cwd,
        name: info.name,
        modified: info.modified.toISOString(),
        messageCount: info.messageCount,
        firstMessage: info.firstMessage.slice(0, 120),
      }));
  }

  private require(sessionId: string): AgentSession | null {
    return this.hub.get(sessionId)?.session ?? null;
  }

  getSession(sessionId: string): AgentSession | null {
    return this.require(sessionId);
  }

  async renameSession(sessionId: string, name: string): Promise<PromptResult> {
    const session = this.require(sessionId);
    if (!session) return { ok: false, error: "Session not open" };
    session.setSessionName(name);
    return { ok: true };
  }

  /** Rename a saved session by file path. Open sessions go through the live
   *  session; closed ones get a session_info entry appended to the file,
   *  exactly what setSessionName writes (empty name clears the title). */
  async renameSavedSession(sessionPath: string, name: string): Promise<PromptResult> {
    const sanitized = name.replace(/[\r\n]+/g, " ").trim();
    for (const [sessionId, managed] of this.hub) {
      if (managed.session.sessionFile === sessionPath) return this.renameSession(sessionId, sanitized);
    }
    try {
      if (!existsSync(sessionPath)) return { ok: false, error: "세션 파일이 없습니다" };
      const lines = (await fs.readFile(sessionPath, "utf8")).trimEnd().split("\n").filter(Boolean);
      let parentId: string | undefined;
      try {
        const last = JSON.parse(lines[lines.length - 1] ?? "") as { id?: unknown };
        if (typeof last.id === "string") parentId = last.id;
      } catch {
        // header-only or malformed tail: parentId stays undefined
      }
      const entry = {
        type: "session_info",
        id: randomUUID().slice(0, 8),
        parentId,
        timestamp: new Date().toISOString(),
        name: sanitized,
      };
      await fs.appendFile(sessionPath, `${JSON.stringify(entry)}\n`);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  private syncMarkerUserIds = new Map<string, string[]>();
  // Messages this GUI process emitted during the current run (message_end), so
  // the turn marker can carry exactly the GUI's own entry ids.
  private guiTurnMessages = new Map<string, unknown[]>();
  private sessionWatcher: FSWatcher | null = null;
  private watchDebounce: NodeJS.Timeout | null = null;
  private watchedFile: string | null = null;

  /** Watch the session file so turns made in the embedded terminal TUI (or any
   *  external writer) can refresh the GUI view. Debounced; renderer ignores while busy. */
  watchSession(sessionId: string, onChange: () => void): void {
    const managed = this.hub.get(sessionId);
    const file = managed?.session.sessionFile;
    if (!file || !existsSync(file)) return;
    if (this.watchedFile === file && this.sessionWatcher) return;
    this.sessionWatcher?.close();
    this.watchedFile = file;
    this.sessionWatcher = fsWatch(file, { persistent: false }, () => {
      if (this.watchDebounce) clearTimeout(this.watchDebounce);
      this.watchDebounce = setTimeout(() => onChange(), 250);
    });
  }

  /** Append the hidden pi-studio-sync marker carrying the ids of the entries
   *  this GUI turn added, so the TUI extension replays exactly those and never
   *  duplicates the TUI's own turns. */
  async syncMarker(sessionId: string, stage: "user" | "turn" = "turn"): Promise<void> {
    const managed = this.hub.get(sessionId);
    if (!managed) return;
    const manager = managed.session.sessionManager;
    const entries = manager.getEntries();
    const leafId = manager.getLeafId();
    let ids: string[] = [];
    if (stage === "user") {
      ids = leafId ? [leafId] : [];
      this.syncMarkerUserIds.set(sessionId, ids);
    } else {
      const prev = this.syncMarkerUserIds.get(sessionId) ?? [];
      const startIdx = prev.length > 0 ? entries.findIndex((entry) => entry.id === prev[0]) : -1;
      const endIdx = leafId ? entries.findIndex((entry) => entry.id === leafId) : -1;
      if (startIdx >= 0 && endIdx >= startIdx) {
        ids = entries.slice(startIdx, endIdx + 1).map((entry) => entry.id);
      } else if (leafId && endIdx >= 0) {
        ids = [leafId];
      }
    }
    manager.appendCustomMessageEntry("pi-studio-sync", "sync", false, { source: "gui", ids });
  }

  /** Write the end-of-run turn marker with the assistant texts accumulated
   *  during the run; the TUI extension injects them as GUI bubbles. */
  private flushTurnMarker(session: AgentSession): void {
    const messages = this.guiTurnMessages.get(session.sessionId) ?? [];
    this.guiTurnMessages.delete(session.sessionId);
    const assistants = messages
      .map((m) => messagePlainText((m as { content?: unknown }).content))
      .filter((t) => t !== "");
    try {
      session.sessionManager.appendCustomMessageEntry("pi-studio-sync", "sync", false, {
        source: "gui",
        stage: "turn",
        assistants,
      });
    } catch {
      // best effort
    }
  }

  /** Re-reads the session file into the managed session so turns written by the
   *  embedded terminal TUI (or any external writer) join the GUI agent's context.
   *  No-op while the GUI streams. Concurrent appends from two processes interleave
   *  parent branches, so the parent chain is linearized into file order. */
  async resyncFromFile(sessionId: string): Promise<PromptResult> {
    const managed = this.hub.get(sessionId);
    if (!managed) return { ok: false, error: "Session not open" };
    const session = managed.session;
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
      (session as unknown as { _refreshFinalizedContext(): void })._refreshFinalizedContext();
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
      console.error("[pi-studio] resync failed:", message);
      return { ok: false, error: message };
    }
  }

  async deleteSession(sessionId: string): Promise<PromptResult> {
    const managed = this.hub.get(sessionId);
    if (!managed) return { ok: false, error: "Session not open" };
    const file = managed.session.sessionFile;
    managed.session.dispose();
    this.hub.delete(sessionId);
    this.busy.delete(sessionId);
    if (file) {
      try {
        await fs.rm(file);
      } catch (err) {
        return { ok: false, error: `Deleted session state but file removal failed: ${String(err)}` };
      }
    }
    return { ok: true };
  }

  async deleteSaved(sessionPath: string): Promise<PromptResult> {
    try {
      await fs.rm(sessionPath);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async disposeSession(sessionId: string): Promise<PromptResult> {
    const managed = this.hub.get(sessionId);
    if (!managed) return { ok: false, error: "Session not open" };
    managed.session.dispose();
    this.hub.delete(sessionId);
    this.busy.delete(sessionId);
    return { ok: true };
  }

  async toggleSkill(sessionId: string, name: string, enabled: boolean): Promise<PromptResult> {
    const managed = this.hub.get(sessionId);
    if (!managed) return { ok: false, error: "Session not open" };
    const globalSkills = await this.skills.listGlobal();
    const allNames = new Set(globalSkills.map((skill) => skill.name));
    let set = this.skillProfiles.get(sessionId);
    if (!set) {
      set = new Set(allNames);
      this.skillProfiles.set(sessionId, set);
    }
    if (enabled) set.add(name);
    else set.delete(name);
    await this.skills.setProfile(sessionId, [...set]);
    try {
      // Rebuild the system prompt so the next turn reflects the toggle.
      await managed.session.reload();
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    return { ok: true };
  }

  async getSkillProfile(sessionId: string): Promise<string[] | null> {
    const set = this.skillProfiles.get(sessionId);
    if (set) return [...set];
    return this.skills.getProfile(sessionId);
  }

  /** Re-reads the stored profile from disk and rebuilds the session system prompt. */
  async reloadSkillProfile(sessionId: string): Promise<PromptResult> {
    const managed = this.hub.get(sessionId);
    if (!managed) return { ok: false, error: "Session not open" };
    const stored = await this.skills.getProfile(sessionId);
    if (stored) this.skillProfiles.set(sessionId, new Set(stored));
    else this.skillProfiles.delete(sessionId);
    await managed.session.reload();
    return { ok: true };
  }

  /** Reload extensions/packages from disk into every idle open session (SDK session.reload). */
  async reloadAll(): Promise<{ reloaded: number; busy: string[] }> {
    const busy: string[] = [];
    let reloaded = 0;
    for (const [sessionId, managed] of this.hub) {
      if (this.busy.get(sessionId)) {
        busy.push(sessionId);
        continue;
      }
      try {
        await managed.session.reload();
        reloaded += 1;
      } catch {
        busy.push(sessionId);
      }
    }
    return { reloaded, busy };
  }

  /** Provider auth status rows (pi CLI /login parity).
   *  readStoredCredential alone misses keyless local servers and ambient env creds,
   *  so readiness follows the same runtime.checkAuth the CLI's `pi auth check` uses. */
  async authProviders(): Promise<Array<{ id: string; name: string; connected: boolean; kind?: string }>> {
    const runtime = await this.getRuntime();
    return Promise.all(
      runtime.getProviders().map(async (provider) => {
        const credential = (await this.sdk()).readStoredCredential(provider.id);
        const auth = await runtime.checkAuth(provider.id).catch(() => undefined);
        // Keyless local servers (baseUrl-only entries) count as connected too.
        return {
          id: provider.id,
          name: provider.name ?? provider.id,
          connected: Boolean(auth) || Boolean(credential),
          kind: auth?.type ?? credential?.type,
        };
      }),
    );
  }

  async authSetApiKey(providerId: string, key: string): Promise<PromptResult> {
    try {
      const runtime = await this.getRuntime();
      // runtime.login persists to auth.json (setRuntimeApiKey is memory-only).
      await runtime.login(providerId, "api_key", {
        prompt: async (p: { type?: string; options?: Array<{ id?: string; label?: string }> }) => {
          if (p.type === "select") {
            const options = p.options ?? [];
            const pick = options.find((o) => /api/i.test(o.id ?? "") || /키|key/i.test(o.label ?? ""));
            return pick?.id ?? options[0]?.id ?? "";
          }
          return key;
        },
        notify: () => {},
      } as Parameters<ModelRuntime["login"]>[2]);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async authLogout(providerId: string): Promise<PromptResult> {
    try {
      const runtime = await this.getRuntime();
      await runtime.logout(providerId);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async prompt(sessionId: string, text: string, images: Attachment[] = [], steer = false): Promise<PromptResult> {
    const session = this.require(sessionId);
    if (!session) return { ok: false, error: "Session not open" };
    try {
      // While a run is active the SDK requires a streaming behavior: steer injects into the
      // current turn after its tool calls, follow-up waits until the run settles.
      const streaming = this.busy.get(sessionId) ?? false;
      const options: {
        images?: Array<{ type: "image"; data: string; mimeType: string }>;
        streamingBehavior?: "followUp" | "steer";
      } = {};
      if (images.length > 0) {
        options.images = images.map((image) => ({
          type: "image" as const,
          data: image.data,
          mimeType: image.mimeType,
        }));
      }
      if (streaming) options.streamingBehavior = steer ? "steer" : "followUp";
      const promptPromise = session.prompt(text, options);
      await promptPromise;
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
      console.error("[pi-studio] prompt failed:", message);
      return { ok: false, error: message };
    }
  }

  /** Pull one queued message out and re-queue the rest in order.
   *  action "edit"/"remove": return text for the editor (or drop it);
   *  action "run": abort the current work and send the message immediately. */
  async queueEdit(
    sessionId: string,
    kind: "steer" | "followUp",
    index: number,
    action: "edit" | "remove" | "run" = "edit",
  ): Promise<{ ok: boolean; text?: string; error?: string }> {
    const session = this.require(sessionId);
    if (!session) return { ok: false, error: "Session not open" };
    try {
      const { steering, followUp } = session.clearQueue();
      const text = kind === "steer" ? steering[index] : followUp[index];
      if (text === undefined) return { ok: false, error: "Queue item not found" };
      const restSteer = steering.filter((_, i) => !(kind === "steer" && i === index));
      const restFollow = followUp.filter((_, i) => !(kind === "followUp" && i === index));
      for (const queued of restSteer) await session.steer(queued);
      for (const queued of restFollow) await session.followUp(queued);
      if (action === "run") {
        // Stop the current run, wait for it to settle so the prompt is not queued behind it.
        await session.abort();
        for (let i = 0; i < 60; i++) {
          if (!(this.busy.get(sessionId) ?? false)) break;
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
        await session.prompt(text);
      }
      return { ok: true, text };
    } catch (err) {
      const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
      console.error("[pi-studio] queueEdit failed:", message);
      return { ok: false, error: message };
    }
  }

  async abort(sessionId: string): Promise<PromptResult> {
    const session = this.require(sessionId);
    if (!session) return { ok: false, error: "Session not open" };
    await session.abort();
    return { ok: true };
  }

  async compact(sessionId: string): Promise<PromptResult> {
    const session = this.require(sessionId);
    if (!session) return { ok: false, error: "Session not open" };
    try {
      await session.compact();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async getStats(sessionId: string) {
    const session = this.require(sessionId);
    if (!session) return null;
    const stats = session.getSessionStats();
    const usage = session.getContextUsage();
    return {
      tokens: stats.tokens.total,
      cost: stats.cost,
      contextTokens: usage?.tokens ?? null,
      contextWindow: usage?.contextWindow ?? null,
      contextPercent: usage?.percent ?? null,
    };
  }

  async setModel(sessionId: string, providerId: string, modelId: string): Promise<PromptResult> {
    const session = this.require(sessionId);
    if (!session) return { ok: false, error: "Session not open" };
    try {
      const runtime = await this.getRuntime();
      const model = runtime.getModel(providerId, modelId);
      if (!model) return { ok: false, error: `Model not found: ${providerId}/${modelId}` };
      await session.setModel(model);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async setThinking(sessionId: string, level: string): Promise<PromptResult> {
    const session = this.require(sessionId);
    if (!session) return { ok: false, error: "Session not open" };
    try {
      // setThinkingLevel clamps to model capabilities.
      session.setThinkingLevel(level as Parameters<AgentSession["setThinkingLevel"]>[0]);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** Session messages straight from the session file: entries appended by the
   *  embedded terminal TUI (or any external writer) are only visible there. */
  async getMessages(sessionId: string): Promise<Array<Record<string, unknown>>> {
    const managed = this.hub.get(sessionId);
    const file = managed?.session.sessionFile;
    if (!file || !existsSync(file)) return [];
    const out: Array<Record<string, unknown>> = [];
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const entry = JSON.parse(trimmed) as { type?: string; message?: Record<string, unknown> };
        if (entry.type === "message" && entry.message) out.push(entry.message);
      } catch {
        // partial trailing line — ignore
      }
    }
    return out;
  }

  async getTree(sessionId: string) {
    const session = this.require(sessionId);
    if (!session) return null;
    return session.sessionManager.getTree();
  }

  async exportSession(sessionId: string, outputPath: string): Promise<PromptResult> {
    const session = this.require(sessionId);
    if (!session) return { ok: false, error: "Session not open" };
    try {
      const path = await session.exportToHtml(outputPath);
      return { ok: true, error: path };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async forkSession(sessionId: string): Promise<CreateSessionResult> {
    const managed = this.hub.get(sessionId);
    if (!managed) return { ok: false, error: "Session not open" };
    const source = managed.session.sessionFile;
    if (!source) return { ok: false, error: "Session has no file" };
    try {
      const manager = (await this.sdk()).SessionManager.forkFrom(source, managed.cwd);
      return this.makeSession(managed.cwd, manager);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async trustCheck(cwd: string): Promise<{ required: boolean; trusted: boolean }> {
    const sdk = await this.sdk();
    const required = sdk.hasTrustRequiringProjectResources(cwd);
    const trusted = required ? new sdk.ProjectTrustStore(sdk.getAgentDir()).get(cwd) === true : true;
    return { required, trusted };
  }

  async trustSet(cwd: string, trusted: boolean): Promise<void> {
    const sdk = await this.sdk();
    new sdk.ProjectTrustStore(sdk.getAgentDir()).set(cwd, trusted);
  }

  async listModels(): Promise<ModelOption[]> {
    const runtime = await this.getRuntime();
    // User-added providers (from ~/.pi/agent/models.json) come first.
    let customProviders = new Set<string>();
    try {
      const { readFile } = await import("node:fs/promises");
      const json = JSON.parse(await readFile(path.join((await this.sdk()).getAgentDir(), "models.json"), "utf8")) as {
        providers?: Record<string, unknown>;
      };
      customProviders = new Set(Object.keys(json.providers ?? {}));
    } catch {
      customProviders = new Set();
    }
    const models = runtime.getAllModels();
    return [
      ...models.filter((model) => customProviders.has(model.provider)),
      ...models.filter((model) => !customProviders.has(model.provider)),
    ].map((model) => ({
      providerId: model.provider,
      modelId: model.id,
      name: `${model.provider}/${model.id}`,
    }));
  }

  async slashCommands(sessionId: string): Promise<Array<{ name: string; description: string; hint?: string; source: "prompt" | "extension" | "skill" }>> {
    const managed = this.hub.get(sessionId);
    if (!managed) return [];
    const session = managed.session;
    const out: Array<{ name: string; description: string; hint?: string; source: "prompt" | "extension" | "skill" }> = [];
    for (const template of session.promptTemplates) {
      out.push({ name: template.name, description: template.description, hint: template.argumentHint, source: "prompt" });
    }
    const taken = new Set(out.map((entry) => entry.name));
    for (const command of session.extensionRunner.getRegisteredCommands()) {
      if (taken.has(command.name)) continue;
      taken.add(command.name);
      out.push({ name: command.invocationName, description: command.description ?? "", source: "extension" });
    }
    let enableSkillCommands = true;
    try {
      const fsMod = await import("node:fs/promises");
      const settings = JSON.parse(await fsMod.readFile(path.join((await this.sdk()).getAgentDir(), "settings.json"), "utf8")) as {
        enableSkillCommands?: boolean;
      };
      enableSkillCommands = settings.enableSkillCommands !== false;
    } catch {
      enableSkillCommands = true;
    }
    if (enableSkillCommands) {
      for (const skill of session.resourceLoader.getSkills().skills) {
        out.push({ name: `skill:${skill.name}`, description: skill.description ?? "", source: "skill" });
      }
    }
    return out;
  }

  async pickDir(): Promise<string | null> {
    const { dialog } = await import("electron");
    const result = await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"] });
    if (result.canceled || result.filePaths.length === 0) return null;
    return path.resolve(result.filePaths[0]);
  }
}
