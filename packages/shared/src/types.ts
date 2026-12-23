import type { AgentSessionEvent } from "@earendil-works/pi-coding-agent";
import type { AgentMessage } from "@earendil-works/pi-agent-core";

export type { AgentMessage, AgentSessionEvent };

/** Raw pi session event forwarded from main to renderer, tagged with its session. */
export interface PiEventEnvelope {
  sessionId: string;
  event: AgentSessionEvent;
}

/** Base64 image attachment (no data: prefix). */
export interface Attachment {
  data: string;
  mimeType: string;
}

export interface SessionMeta {
  sessionId: string;
  name?: string;
  cwd: string;
  /** Session file path (jsonl), used by the terminal tab and drag references. */
  path?: string;
  providerId?: string;
  modelId?: string;
  modelName?: string;
  thinking?: string;
  busy: boolean;
  messageCount: number;
}

export interface SavedSessionInfo {
  path: string;
  id: string;
  cwd: string;
  name?: string;
  modified: string;
  messageCount: number;
  firstMessage: string;
}

/** Per-project preferences keyed by the project's cwd (full path), persisted
 *  in ~/.pi-studio/config.json under `projectPrefs`. `name` overrides the
 *  folder-leaf display title; `pinned` floats the project to the top of the
 *  saved-sessions group list regardless of sort order. */
export interface ProjectPrefs {
  name?: string;
  pinned?: boolean;
}

/** Provider auth status row for the settings GUI (pi CLI /login parity). */
export interface ProviderAuthRow {
  id: string;
  name: string;
  connected: boolean;
  kind?: string;
}

export interface ModelOption {
  providerId: string;
  modelId: string;
  name: string;
}

export interface CreateSessionResult {
  ok: boolean;
  meta?: SessionMeta;
  error?: string;
}

export interface SlashCommandEntry {
  name: string;
  description: string;
  hint?: string;
  source: "prompt" | "extension" | "skill";
}

export interface SlashArgCompletion {
  name: string;
  description: string;
}

export interface PromptResult {
  ok: boolean;
  error?: string;
}

export interface ExportSessionResult {
  ok: boolean;
  path?: string;
  error?: string;
}

/** Result of reloading open sessions after package updates. */
export interface ReloadResult {
  reloaded: number;
  busy: string[];
}

/** Result of pulling a queued message back into the editor. */
export interface QueueEditResult {
  ok: boolean;
  text?: string;
  error?: string;
}

/** Interactive UI request from an extension (select/confirm/input/editor), rendered in-GUI. */
export interface ExtUiRequest {
  id: string;
  sessionId: string;
  kind: "select" | "confirm" | "input" | "editor";
  title: string;
  options?: string[];
  message?: string;
  placeholder?: string;
}

export interface SessionStatsInfo {
  tokens: number;
  cost: number;
  contextTokens: number | null;
  contextWindow: number | null;
  contextPercent: number | null;
}

export interface PackageUpdateRow {
  source: string;
  kind: "npm" | "git" | "local";
  name: string;
  installed?: string;
  latest?: string;
  updateAvailable: boolean;
}

export interface UpdateStatus {
  self: { current: string; latest?: string; updateAvailable: boolean };
  packages: PackageUpdateRow[];
  checkedAt: string;
}

export interface SkillRow {
  name: string;
  description: string;
  dir: string;
}

export interface InstallSkillResult {
  ok: boolean;
  skill?: SkillRow;
  error?: string;
}

export interface McpServerRow {
  name: string;
  kind: "stdio" | "http";
  command?: string;
  url?: string;
  enabled: boolean;
}

export interface McpAddSpec {
  command?: string;
  args?: string[];
  url?: string;
  exposure?: "codemode" | "direct" | "deferred" | "hidden" | string;
  description?: string;
}

export interface McpCliResult {
  code: number | null;
  output: string;
}

export interface PiSettings {
  defaultProvider?: string;
  defaultModel?: string;
  defaultThinkingLevel?: string;
  hideThinkingBlock?: boolean;
  enableSkillCommands?: boolean;
  steeringMode?: "all" | "one-at-a-time";
  followUpMode?: "all" | "one-at-a-time";
  defaultProjectTrust?: "ask" | "always" | "never";
}

export type ThinkingLevelOption = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

/** API surface exposed to the renderer via preload/contextBridge. */
export interface PiStudioApi {
  /** True only when a test env flag (PI_GUI_AUTOSMOKE / PI_GUI_UIEVID) is set;
   *  gates the __piGuiTest automation hooks so they never ship active. */
  isTestMode: boolean;
  createSession(cwd?: string, modelSpec?: string): Promise<CreateSessionResult>;
  restoreSession(): Promise<CreateSessionResult>;
  slashCommands(sessionId: string): Promise<SlashCommandEntry[]>;
  slashArgCompletions(sessionId: string, cmdName: string, prefix: string): Promise<SlashArgCompletion[]>;
  extCustomKey(sessionId: string, key: string): Promise<void>;
  openSession(path: string): Promise<CreateSessionResult>;
  continueSession(cwd: string): Promise<CreateSessionResult>;
  listSavedSessions(cwd?: string): Promise<SavedSessionInfo[]>;
  renameSession(sessionId: string, name: string): Promise<PromptResult>;
  /** Rename a saved session by file path (works for closed sessions too). */
  renameSavedSession(path: string, name: string): Promise<PromptResult>;
  deleteSession(sessionId: string): Promise<PromptResult>;
  deleteSavedSession(path: string): Promise<PromptResult>;
  disposeSession(sessionId: string): Promise<PromptResult>;
  prompt(sessionId: string, text: string, images?: Attachment[], steer?: boolean): Promise<PromptResult>;
  queueEdit(sessionId: string, kind: "steer" | "followUp", index: number, action?: "edit" | "remove" | "run"): Promise<QueueEditResult>;
  abort(sessionId: string): Promise<PromptResult>;
  compact(sessionId: string): Promise<PromptResult>;
  getStats(sessionId: string): Promise<SessionStatsInfo | null>;
  setModel(sessionId: string, providerId: string, modelId: string): Promise<PromptResult>;
  setThinking(sessionId: string, level: ThinkingLevelOption): Promise<PromptResult>;
  getSessions(): Promise<SessionMeta[]>;
  getMessages(sessionId: string): Promise<AgentMessage[]>;
  getTree(sessionId: string): Promise<unknown>;
  exportSession(sessionId: string, outputPath: string): Promise<ExportSessionResult>;
  forkSession(sessionId: string): Promise<CreateSessionResult>;
  trustCheck(cwd: string): Promise<{ required: boolean; trusted: boolean }>;
  trustSet(cwd: string, trusted: boolean): Promise<void>;
  saveHtmlDialog(): Promise<string | null>;
  getConfig(): Promise<Record<string, unknown>>;
  setConfig(patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  listModels(): Promise<ModelOption[]>;
  pickDir(): Promise<string | null>;
  openInExplorer(path: string): Promise<PromptResult>;
  /** Open a URL in the OS default browser, never inside the app window. */
  openExternal(url: string): Promise<PromptResult>;
  pickFiles(): Promise<string[]>;
  readFileAsBase64(path: string): Promise<{ data: string; mimeType: string }>;
  checkUpdates(): Promise<UpdateStatus>;
  reloadSessions(): Promise<ReloadResult>;
  runUpdate(targets: string[]): Promise<{ code: number | null; output: string }>;
  restartApp(): Promise<void>;
  skillsList(): Promise<SkillRow[]>;
  skillsInstall(kind: "local" | "git" | "npm", spec: string): Promise<InstallSkillResult>;
  skillsRemove(name: string): Promise<PromptResult>;
  skillsProfile(sessionId: string): Promise<string[] | null>;
  skillsToggle(sessionId: string, name: string, enabled: boolean): Promise<PromptResult>;
  mcpList(): Promise<McpServerRow[]>;
  mcpAdd(name: string, spec: McpAddSpec): Promise<PromptResult>;
  mcpRemove(name: string): Promise<PromptResult>;
  mcpSetEnabled(name: string, enabled: boolean): Promise<PromptResult>;
  mcpStatus(): Promise<McpCliResult>;
  mcpLogin(name: string): Promise<McpCliResult>;
  mcpLogout(name: string): Promise<McpCliResult>;
  settingsGet(): Promise<PiSettings>;
  settingsSet(patch: PiSettings): Promise<PiSettings>;
  authProviders(): Promise<ProviderAuthRow[]>;
  authSetApiKey(providerId: string, key: string): Promise<PromptResult>;
  authLogout(providerId: string): Promise<PromptResult>;
  termOpen(tabId: string, cwd: string, args: string[]): Promise<void>;
  termWrite(tabId: string, data: string): Promise<void>;
  termResize(tabId: string, cols: number, rows: number): Promise<void>;
  termKill(tabId: string): Promise<void>;
  onTermEvent(listener: (tabId: string, event: string, payload: unknown) => void): () => void;
  watchSession(sessionId: string): Promise<void>;
  syncMarker(sessionId: string, stage?: "user" | "turn"): Promise<void>;
  resyncSession(sessionId: string): Promise<PromptResult>;
  onSessionExternal(listener: (sessionId: string) => void): () => void;
  onActivate(listener: (sessionId: string) => void): () => void;
  onNotice(listener: (sessionId: string, message: string, type: string) => void): () => void;
  onExtCustom(listener: (sessionId: string, lines: string[] | null) => void): () => void;
  onUiRequest(listener: (sessionId: string, payload: ExtUiRequest) => void): () => void;
  extUiAnswer(sessionId: string, id: string, value: string | boolean | null): Promise<void>;
  onEvent(listener: (envelope: PiEventEnvelope) => void): () => void;
}
