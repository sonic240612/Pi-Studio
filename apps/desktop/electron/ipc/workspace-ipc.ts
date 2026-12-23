import type { McpAddSpec } from "@pi-studio/shared";
import { app, ipcMain } from "electron";
import type { McpService } from "../services/mcp-service.js";
import type { PiService } from "../services/pi-service.js";
import type { SkillService } from "../services/skill-service.js";
import type { TerminalService } from "../services/terminal-service.js";
import type { UpdateService } from "../services/update-service.js";

export interface WorkspaceIpcDeps {
  pi: PiService;
  skills: SkillService;
  mcp: McpService;
  updates: UpdateService;
  terminals: TerminalService;
}

export function registerWorkspaceIpc({ pi, skills, mcp, updates, terminals }: WorkspaceIpcDeps): void {
  ipcMain.handle("updates:check", async () => updates.check());
  ipcMain.handle("updates:run", async (_event, targets: string[]) => updates.run(targets));
  ipcMain.handle("updates:restart", async () => {
    app.relaunch();
    app.exit(0);
  });
  ipcMain.handle("updates:reloadSessions", async () => pi.reloadAll());

  ipcMain.handle("term:open", async (_event, tabId: string, cwd: string, args: string[]) => {
    terminals.open(tabId, cwd, args);
  });
  ipcMain.handle("term:write", async (_event, tabId: string, data: string) => {
    terminals.write(tabId, data);
  });
  ipcMain.handle("term:resize", async (_event, tabId: string, cols: number, rows: number) => {
    terminals.resize(tabId, cols, rows);
  });
  ipcMain.handle("term:kill", async (_event, tabId: string) => {
    terminals.kill(tabId);
  });

  ipcMain.handle("skills:list", async () => skills.listGlobal());
  ipcMain.handle("skills:install", async (_event, kind: string, spec: string) => {
    try {
      if (kind === "local") return { ok: true, skill: await skills.installLocal(spec) };
      if (kind === "git") return { ok: true, skill: await skills.installGit(spec) };
      if (kind === "npm") return { ok: true, skill: await skills.installNpm(spec) };
      return { ok: false, error: `알 수 없는 설치 종류: ${kind}` };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle("skills:remove", async (_event, name: string) => {
    await skills.remove(name);
    return { ok: true };
  });
  ipcMain.handle("skills:profile", async (_event, sessionId: string) => pi.getSkillProfile(sessionId));
  ipcMain.handle("skills:toggle", async (_event, sessionId: string, name: string, enabled: boolean) =>
    pi.toggleSkill(sessionId, name, enabled),
  );

  ipcMain.handle("mcp:list", async () => mcp.list());
  ipcMain.handle("mcp:add", async (_event, name: string, spec: McpAddSpec) => mcp.add(name, spec));
  ipcMain.handle("mcp:remove", async (_event, name: string) => mcp.remove(name));
  ipcMain.handle("mcp:setEnabled", async (_event, name: string, enabled: boolean) => mcp.setEnabled(name, enabled));
  ipcMain.handle("mcp:status", async () => mcp.status());
  ipcMain.handle("mcp:login", async (_event, name: string) => mcp.login(name));
  ipcMain.handle("mcp:logout", async (_event, name: string) => mcp.logout(name));
}
