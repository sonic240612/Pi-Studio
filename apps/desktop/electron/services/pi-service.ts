import type { AgentSession, AgentSessionEvent, SessionManager } from "@earendil-works/pi-coding-agent";
import type {
  Attachment,
  CreateSessionResult,
  ExportSessionResult,
  ExtUiRequest,
  ModelOption,
  PromptResult,
  ProviderAuthRow,
  QueueEditResult,
  ReloadResult,
  SavedSessionInfo,
  SessionMeta,
  SessionStatsInfo,
  SlashArgCompletion,
  SlashCommandEntry,
} from "@pi-studio/shared";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import { PI_LIMITS } from "../constants/limits.js";
import { agentSettingsPath } from "../constants/paths.js";
import type { JsonKeyValueStore } from "../ports/config-store.js";
import type { SkillProfileStore } from "../ports/skill-profile-store.js";
import { readJsonFile } from "../utils/json-store.js";
import { ExtensionUiBridge } from "./extension-ui-bridge.js";
import { ModelService } from "./model-service.js";
import { flushNewSessionHeader, loadBuiltinExtensions, loadPiSdk, type PiSdk } from "./pi-sdk.js";
import { SessionSyncService } from "./session-sync-service.js";

interface ManagedSession {
  session: AgentSession;
  cwd: string;
}

/**
 * Orchestrates concurrent pi AgentSessions in the Electron main process.
 * Delegates model/auth concerns to ModelService, extension UI bridging to ExtensionUiBridge,
 * file-based TUI synchronization to SessionSyncService, and persistence to injected stores (DIP).
 */
export class PiService {
  private hub = new Map<string, ManagedSession>();
  private busy = new Map<string, boolean>();
  private listeners = new Set<(sessionId: string, event: AgentSessionEvent) => void>();
  /** Per-session enabled global skill names; absent means "all enabled". */
  private skillProfiles = new Map<string, Set<string>>();
  private lastSessionPath: string | null = null;
  private lastSessionLoaded: Promise<void> | null = null;

  constructor(
    private readonly skills: SkillProfileStore,
    private readonly configStore: JsonKeyValueStore,
    private readonly models: ModelService = new ModelService(),
    private readonly uiBridge: ExtensionUiBridge = new ExtensionUiBridge(),
    private readonly sync: SessionSyncService = new SessionSyncService(),
  ) {}

  // --- Event & UI subscriptions ---

  onEvent(listener: (sessionId: string, event: AgentSessionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onNotice(listener: (sessionId: string, message: string, type: string) => void): () => void {
    return this.uiBridge.onNotice(listener);
  }

  onExtCustom(listener: (sessionId: string, lines: string[] | null) => void): () => void {
    return this.uiBridge.onExtCustom(listener);
  }

  onUiRequest(listener: (sessionId: string, payload: ExtUiRequest) => void): () => void {
    return this.uiBridge.onUiRequest(listener);
  }

  answerUi(sessionId: string, id: string, value: unknown): void {
    this.uiBridge.answerUi(sessionId, id, value);
  }

  extCustomKey(sessionId: string, key: string): Promise<void> {
    return this.uiBridge.sendCustomKey(sessionId, key);
  }

  // --- Session lifecycle ---

  private sdk(): Promise<PiSdk> {
    return loadPiSdk();
  }

  private require(sessionId: string): AgentSession | null {
    return this.hub.get(sessionId)?.session ?? null;
  }

  getSession(sessionId: string): AgentSession | null {
    return this.require(sessionId);
  }

  private releaseSession(sessionId: string): void {
    const managed = this.hub.get(sessionId);
    if (!managed) return;
    managed.session.dispose();
    this.hub.delete(sessionId);
    this.busy.delete(sessionId);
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

  private async makeSession(cwd: string, manager: SessionManager, modelSpec?: string): Promise<CreateSessionResult> {
    const sdk = await this.sdk();
    try {
      const sessionId = manager.getSessionId();
      const stored = await this.skills.getProfile(sessionId);
      if (stored) this.skillProfiles.set(sessionId, new Set(stored));
      const storeDir = this.skills.storeDir;
      const builtins = await loadBuiltinExtensions();

      const loader = new sdk.DefaultResourceLoader({
        cwd,
        agentDir: sdk.getAgentDir(),
        extensionFactories: builtins,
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

      const model = await this.models.resolveModel(modelSpec);
      if (modelSpec && !model) {
        return { ok: false, error: `Model not found: ${modelSpec}` };
      }

      const { session } = await sdk.createAgentSession({ cwd, resourceLoader: loader, sessionManager: manager, model });
      await session.bindExtensions({
        mode: "rpc",
        uiContext: this.uiBridge.createContextForSession(session.sessionId),
        abortHandler: () => {
          void session.abort();
        },
        onError: (err) => {
          console.error("[pi-studio] extension error:", err);
        },
      });

      this.subscribeSessionEvents(session);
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

  private subscribeSessionEvents(session: AgentSession): void {
    session.subscribe((event) => {
      if (event.type === "agent_start") this.busy.set(session.sessionId, true);
      if (event.type === "agent_settled") {
        this.busy.set(session.sessionId, false);
        this.sync.flushTurnMarker(session);
      }
      if (event.type === "message_end") {
        const message = event.message as { role?: string; content?: unknown };
        if (message.role === "user") {
          this.sync.writeGuiUserMarker(session, message.content);
        } else if (message.role === "assistant") {
          this.sync.recordGuiAssistantMessage(session.sessionId, message);
        }
      }
      for (const listener of this.listeners) listener(session.sessionId, event);
    });
  }

  async createSession(cwd?: string, modelSpec?: string): Promise<CreateSessionResult> {
    const dir = cwd ?? os.homedir();
    let spec = (await this.models.getDefaultModelSpec()) ?? modelSpec;
    if (spec && spec !== modelSpec && !(await this.models.resolveModel(spec))) spec = modelSpec;
    const manager = (await this.sdk()).SessionManager.create(dir);
    flushNewSessionHeader(manager);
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

  private loadLastSession(): Promise<void> {
    this.lastSessionLoaded ??= this.configStore
      .read<{ lastSession?: unknown }>()
      .then((parsed) => {
        this.lastSessionPath = typeof parsed.lastSession === "string" ? parsed.lastSession : null;
      })
      .catch(() => {
        this.lastSessionPath = null;
      });
    return this.lastSessionLoaded;
  }

  private rememberSession(sessionPath: string | undefined): void {
    if (!sessionPath) return;
    this.lastSessionPath = sessionPath;
    void this.configStore.patch({ lastSession: sessionPath }).catch(() => undefined);
  }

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
      .map((info) => ({
        path: info.path,
        id: info.id,
        cwd: info.cwd,
        name: info.name,
        modified: info.modified.toISOString(),
        messageCount: info.messageCount,
        firstMessage: info.firstMessage.slice(0, PI_LIMITS.FIRST_MESSAGE_PREVIEW_LENGTH),
      }));
  }

  async renameSession(sessionId: string, name: string): Promise<PromptResult> {
    const session = this.require(sessionId);
    if (!session) return { ok: false, error: "Session not open" };
    session.setSessionName(name);
    return { ok: true };
  }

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
        // header-only or malformed tail
      }
      const entry = {
        type: "session_info",
        id: randomUUID().slice(0, PI_LIMITS.SESSION_ENTRY_ID_LENGTH),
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

  async deleteSession(sessionId: string): Promise<PromptResult> {
    const managed = this.hub.get(sessionId);
    if (!managed) return { ok: false, error: "Session not open" };
    const file = managed.session.sessionFile;
    this.releaseSession(sessionId);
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
      for (const [sessionId, managed] of [...this.hub]) {
        if (managed.session.sessionFile === sessionPath) {
          this.releaseSession(sessionId);
        }
      }
      await fs.rm(sessionPath);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async disposeSession(sessionId: string): Promise<PromptResult> {
    if (!this.hub.has(sessionId)) return { ok: false, error: "Session not open" };
    this.releaseSession(sessionId);
    return { ok: true };
  }

  // --- Sync delegation ---

  watchSession(sessionId: string, onChange: () => void): void {
    this.sync.watchSession(this.require(sessionId), onChange);
  }

  async syncMarker(sessionId: string, stage: "user" | "turn" = "turn"): Promise<void> {
    const session = this.require(sessionId);
    if (!session) return;
    this.sync.appendIdMarker(session, stage);
  }

  async resyncFromFile(sessionId: string): Promise<PromptResult> {
    return this.sync.resyncFromFile(this.require(sessionId));
  }

  // --- Skills & Reload ---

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

  async reloadSkillProfile(sessionId: string): Promise<PromptResult> {
    const managed = this.hub.get(sessionId);
    if (!managed) return { ok: false, error: "Session not open" };
    const stored = await this.skills.getProfile(sessionId);
    if (stored) this.skillProfiles.set(sessionId, new Set(stored));
    else this.skillProfiles.delete(sessionId);
    await managed.session.reload();
    return { ok: true };
  }

  async reloadAll(): Promise<ReloadResult> {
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

  // --- Model & Auth delegation ---

  listModels(): Promise<ModelOption[]> {
    return this.models.listModels();
  }

  authProviders(): Promise<ProviderAuthRow[]> {
    return this.models.authProviders();
  }

  authSetApiKey(providerId: string, key: string): Promise<PromptResult> {
    return this.models.authSetApiKey(providerId, key);
  }

  authLogout(providerId: string): Promise<PromptResult> {
    return this.models.authLogout(providerId);
  }

  // --- Prompting & Session operations ---

  async prompt(sessionId: string, text: string, images: Attachment[] = [], steer = false): Promise<PromptResult> {
    const session = this.require(sessionId);
    if (!session) return { ok: false, error: "Session not open" };
    try {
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
      await session.prompt(text, options);
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
      console.error("[pi-studio] prompt failed:", message);
      return { ok: false, error: message };
    }
  }

  async queueEdit(
    sessionId: string,
    kind: "steer" | "followUp",
    index: number,
    action: "edit" | "remove" | "run" = "edit",
  ): Promise<QueueEditResult> {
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
        await session.abort();
        for (let i = 0; i < PI_LIMITS.ABORT_POLL_MAX_ATTEMPTS; i++) {
          if (!(this.busy.get(sessionId) ?? false)) break;
          await new Promise((resolve) => setTimeout(resolve, PI_LIMITS.ABORT_POLL_INTERVAL_MS));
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

  async getStats(sessionId: string): Promise<SessionStatsInfo | null> {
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
      const runtime = await this.models.getRuntime();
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
      session.setThinkingLevel(level as Parameters<AgentSession["setThinkingLevel"]>[0]);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async getMessages(sessionId: string): Promise<Array<Record<string, unknown>>> {
    const file = this.require(sessionId)?.sessionFile;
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

  async getTree(sessionId: string): Promise<unknown> {
    const session = this.require(sessionId);
    if (!session) return null;
    return session.sessionManager.getTree();
  }

  async exportSession(sessionId: string, outputPath: string): Promise<ExportSessionResult> {
    const session = this.require(sessionId);
    if (!session) return { ok: false, error: "Session not open" };
    try {
      const exportedPath = await session.exportToHtml(outputPath);
      return { ok: true, path: exportedPath };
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

  async slashCommands(sessionId: string): Promise<SlashCommandEntry[]> {
    const managed = this.hub.get(sessionId);
    if (!managed) return [];
    const session = managed.session;
    const out: SlashCommandEntry[] = [];
    for (const template of session.promptTemplates) {
      out.push({ name: template.name, description: template.description, hint: template.argumentHint, source: "prompt" });
    }
    const taken = new Set(out.map((entry) => entry.name));
    for (const command of session.extensionRunner.getRegisteredCommands()) {
      if (taken.has(command.name)) continue;
      taken.add(command.name);
      out.push({ name: command.invocationName, description: command.description ?? "", source: "extension" });
    }
    const settings = await readJsonFile<{ enableSkillCommands?: boolean }>(
      agentSettingsPath((await this.sdk()).getAgentDir()),
      {},
    );
    if (settings.enableSkillCommands !== false) {
      for (const skill of session.resourceLoader.getSkills().skills) {
        out.push({ name: `skill:${skill.name}`, description: skill.description ?? "", source: "skill" });
      }
    }
    return out;
  }

  async slashArgCompletions(sessionId: string, cmdName: string, prefix: string): Promise<SlashArgCompletion[]> {
    const managed = this.hub.get(sessionId);
    if (!managed) return [];
    for (const command of managed.session.extensionRunner.getRegisteredCommands()) {
      if (command.name !== cmdName && command.invocationName !== cmdName) continue;
      if (!command.getArgumentCompletions) return [];
      try {
        const items = await command.getArgumentCompletions(prefix);
        return (items ?? [])
          .slice(0, PI_LIMITS.SLASH_ARG_COMPLETIONS_MAX)
          .map((item) => ({ name: item.value, description: item.description ?? item.label }))
          .filter((item) => item.name);
      } catch {
        return [];
      }
    }
    return [];
  }
}
