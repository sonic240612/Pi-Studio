import type { JsonKeyValueStore } from "../ports/config-store.js";
import type { McpService } from "../services/mcp-service.js";
import type { PiService } from "../services/pi-service.js";
import type { SkillService } from "../services/skill-service.js";
import type { TerminalService } from "../services/terminal-service.js";
import type { UpdateService } from "../services/update-service.js";
import { registerSessionIpc } from "./session-ipc.js";
import { registerSystemIpc } from "./system-ipc.js";
import { registerWorkspaceIpc } from "./workspace-ipc.js";

export interface AllIpcDeps {
  pi: PiService;
  skills: SkillService;
  mcp: McpService;
  updates: UpdateService;
  terminals: TerminalService;
  configStore: JsonKeyValueStore;
  settingsStore: JsonKeyValueStore;
}

export function registerAllIpc(deps: AllIpcDeps): void {
  registerSessionIpc(deps.pi);
  registerWorkspaceIpc(deps);
  registerSystemIpc(deps);
}
