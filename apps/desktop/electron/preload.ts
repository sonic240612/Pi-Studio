import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { Attachment, ExtUiRequest, PiEventEnvelope, PiStudioApi } from "@pi-studio/shared";

const api: PiStudioApi = {
  isTestMode: Boolean(process.env.PI_GUI_AUTOSMOKE || process.env.PI_GUI_UIEVID),
  createSession: (cwd?: string, modelSpec?: string) => ipcRenderer.invoke("session:create", cwd, modelSpec),
  restoreSession: () => ipcRenderer.invoke("session:restore"),
  slashCommands: (sessionId: string) => ipcRenderer.invoke("session:slashCommands", sessionId),
  slashArgCompletions: (sessionId: string, cmdName: string, prefix: string) =>
    ipcRenderer.invoke("session:slashArgCompletions", sessionId, cmdName, prefix),
  extCustomKey: (sessionId: string, key: string) => ipcRenderer.invoke("ext:customKey", sessionId, key),
  extUiAnswer: (sessionId: string, id: string, value: string | boolean | null) =>
    ipcRenderer.invoke("ext:uiAnswer", sessionId, id, value),
  onUiRequest: (listener: (sessionId: string, payload: ExtUiRequest) => void) => {
    const wrapped = (_event: IpcRendererEvent, payload: ExtUiRequest): void => {
      listener(payload.sessionId, payload);
    };
    ipcRenderer.on("pi:extUi", wrapped);
    return () => {
      ipcRenderer.removeListener("pi:extUi", wrapped);
    };
  },
  onExtCustom: (listener: (sessionId: string, lines: string[] | null) => void) => {
    const wrapped = (_event: IpcRendererEvent, payload: { sessionId: string; lines: string[] | null }): void => {
      listener(payload.sessionId, payload.lines);
    };
    ipcRenderer.on("pi:extCustom", wrapped);
    return () => {
      ipcRenderer.removeListener("pi:extCustom", wrapped);
    };
  },
  openSession: (sessionPath: string) => ipcRenderer.invoke("session:open", sessionPath),
  continueSession: (cwd: string) => ipcRenderer.invoke("session:continue", cwd),
  listSavedSessions: (cwd?: string) => ipcRenderer.invoke("session:listSaved", cwd),
  renameSession: (sessionId: string, name: string) => ipcRenderer.invoke("session:rename", sessionId, name),
  renameSavedSession: (path: string, name: string) => ipcRenderer.invoke("session:renameSaved", path, name),
  deleteSession: (sessionId: string) => ipcRenderer.invoke("session:delete", sessionId),
  deleteSavedSession: (sessionPath: string) => ipcRenderer.invoke("session:deleteSaved", sessionPath),
  disposeSession: (sessionId: string) => ipcRenderer.invoke("session:dispose", sessionId),
  prompt: (sessionId: string, text: string, images?: Attachment[], steer?: boolean) =>
    ipcRenderer.invoke("session:prompt", sessionId, text, images ?? [], steer ?? false),
  queueEdit: (sessionId: string, kind: "steer" | "followUp", index: number, action?: "edit" | "remove" | "run") =>
    ipcRenderer.invoke("session:queueEdit", sessionId, kind, index, action ?? "edit"),
  abort: (sessionId: string) => ipcRenderer.invoke("session:abort", sessionId),
  compact: (sessionId: string) => ipcRenderer.invoke("session:compact", sessionId),
  getStats: (sessionId: string) => ipcRenderer.invoke("session:stats", sessionId),
  setModel: (sessionId: string, providerId: string, modelId: string) =>
    ipcRenderer.invoke("session:setModel", sessionId, providerId, modelId),
  setThinking: (sessionId: string, level) => ipcRenderer.invoke("session:setThinking", sessionId, level),
  getSessions: () => ipcRenderer.invoke("session:getAll"),
  getMessages: (sessionId: string) => ipcRenderer.invoke("session:getMessages", sessionId),
  getTree: (sessionId: string) => ipcRenderer.invoke("session:tree", sessionId),
  exportSession: (sessionId: string, outputPath: string) => ipcRenderer.invoke("session:export", sessionId, outputPath),
  forkSession: (sessionId: string) => ipcRenderer.invoke("session:fork", sessionId),
  trustCheck: (cwd: string) => ipcRenderer.invoke("trust:check", cwd),
  trustSet: (cwd: string, trusted: boolean) => ipcRenderer.invoke("trust:set", cwd, trusted),
  saveHtmlDialog: () => ipcRenderer.invoke("dialog:saveHtml"),
  getConfig: () => ipcRenderer.invoke("gui:config", {}),
  setConfig: (patch: Record<string, unknown>) => ipcRenderer.invoke("gui:config", patch),
  listModels: () => ipcRenderer.invoke("models:list"),
  pickDir: () => ipcRenderer.invoke("dialog:pickDir"),
  openInExplorer: (path: string) => ipcRenderer.invoke("shell:openPath", path),
  openExternal: (url: string) => ipcRenderer.invoke("shell:openExternal", url),
  pickFiles: () => ipcRenderer.invoke("files:pick"),
  readFileAsBase64: (filePath: string) => ipcRenderer.invoke("files:read", filePath),
  checkUpdates: () => ipcRenderer.invoke("updates:check"),
  runUpdate: (targets: string[]) => ipcRenderer.invoke("updates:run", targets),
  restartApp: () => ipcRenderer.invoke("updates:restart"),
  reloadSessions: () => ipcRenderer.invoke("updates:reloadSessions"),
  skillsList: () => ipcRenderer.invoke("skills:list"),
  skillsInstall: (kind, spec) => ipcRenderer.invoke("skills:install", kind, spec),
  skillsRemove: (name: string) => ipcRenderer.invoke("skills:remove", name),
  skillsProfile: (sessionId: string) => ipcRenderer.invoke("skills:profile", sessionId),
  skillsToggle: (sessionId: string, name: string, enabled: boolean) =>
    ipcRenderer.invoke("skills:toggle", sessionId, name, enabled),
  mcpList: () => ipcRenderer.invoke("mcp:list"),
  mcpAdd: (name: string, spec: { command?: string; args?: string[]; url?: string; exposure?: string; description?: string }) =>
    ipcRenderer.invoke("mcp:add", name, spec),
  mcpRemove: (name: string) => ipcRenderer.invoke("mcp:remove", name),
  mcpSetEnabled: (name: string, enabled: boolean) => ipcRenderer.invoke("mcp:setEnabled", name, enabled),
  mcpStatus: () => ipcRenderer.invoke("mcp:status"),
  mcpLogin: (name: string) => ipcRenderer.invoke("mcp:login", name),
  mcpLogout: (name: string) => ipcRenderer.invoke("mcp:logout", name),
  settingsGet: () => ipcRenderer.invoke("settings:get"),
  settingsSet: (patch: Record<string, unknown>) => ipcRenderer.invoke("settings:set", patch),
  authProviders: () => ipcRenderer.invoke("auth:providers"),
  authSetApiKey: (providerId: string, key: string) => ipcRenderer.invoke("auth:setApiKey", providerId, key),
  authLogout: (providerId: string) => ipcRenderer.invoke("auth:logout", providerId),
  termOpen: (tabId: string, cwd: string, args: string[]) => ipcRenderer.invoke("term:open", tabId, cwd, args),
  termWrite: (tabId: string, data: string) => ipcRenderer.invoke("term:write", tabId, data),
  termResize: (tabId: string, cols: number, rows: number) => ipcRenderer.invoke("term:resize", tabId, cols, rows),
  termKill: (tabId: string) => ipcRenderer.invoke("term:kill", tabId),
  watchSession: (sessionId: string) => ipcRenderer.invoke("session:watch", sessionId),
  syncMarker: (sessionId: string, stage?: "user" | "turn") => ipcRenderer.invoke("session:syncMarker", sessionId, stage),
  resyncSession: (sessionId: string) => ipcRenderer.invoke("session:resync", sessionId),
  onSessionExternal: (listener: (sessionId: string) => void) => {
    const wrapped = (_event: IpcRendererEvent, sessionId: string): void => {
      listener(sessionId);
    };
    ipcRenderer.on("session:external", wrapped);
    return () => {
      ipcRenderer.removeListener("session:external", wrapped);
    };
  },
  onTermEvent: (listener: (tabId: string, event: string, payload: unknown) => void) => {
    const wrapped = (_event: IpcRendererEvent, payload: { tabId: string; event: string; payload: unknown }): void => {
      listener(payload.tabId, payload.event, payload.payload);
    };
    ipcRenderer.on("term:event", wrapped);
    return () => {
      ipcRenderer.removeListener("term:event", wrapped);
    };
  },
  onActivate: (listener: (sessionId: string) => void) => {
    const wrapped = (_event: IpcRendererEvent, sessionId: string): void => {
      listener(sessionId);
    };
    ipcRenderer.on("pi:activate", wrapped);
    return () => {
      ipcRenderer.removeListener("pi:activate", wrapped);
    };
  },
  onEvent: (listener: (envelope: PiEventEnvelope) => void) => {
    const wrapped = (_event: IpcRendererEvent, envelope: PiEventEnvelope): void => {
      listener(envelope);
    };
    ipcRenderer.on("pi:event", wrapped);
    return () => {
      ipcRenderer.removeListener("pi:event", wrapped);
    };
  },
  onNotice: (listener: (sessionId: string, message: string, type: string) => void) => {
    const wrapped = (_event: IpcRendererEvent, notice: { sessionId: string; message: string; type: string }): void => {
      listener(notice.sessionId, notice.message, notice.type);
    };
    ipcRenderer.on("pi:notice", wrapped);
    return () => {
      ipcRenderer.removeListener("pi:notice", wrapped);
    };
  },
};

contextBridge.exposeInMainWorld("piGui", api);
