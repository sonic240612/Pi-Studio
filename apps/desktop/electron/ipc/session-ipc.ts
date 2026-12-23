import type { Attachment } from "@pi-studio/shared";
import { BrowserWindow, ipcMain } from "electron";
import type { PiService } from "../services/pi-service.js";

export function registerSessionIpc(pi: PiService): void {
  ipcMain.handle("session:create", async (_event, cwd?: string) => pi.createSession(cwd, process.env.PI_GUI_MODEL));
  ipcMain.handle("session:restore", async () => pi.restore(process.env.PI_GUI_MODEL));
  ipcMain.handle("session:slashCommands", async (_event, sessionId: string) => pi.slashCommands(sessionId));
  ipcMain.handle("session:slashArgCompletions", async (_event, sessionId: string, cmdName: string, prefix: string) =>
    pi.slashArgCompletions(sessionId, cmdName, prefix),
  );
  ipcMain.handle("ext:customKey", async (_event, sessionId: string, key: string) => pi.extCustomKey(sessionId, key));
  ipcMain.handle("ext:uiAnswer", async (_event, sessionId: string, id: string, value: string | boolean | null) => {
    pi.answerUi(sessionId, id, value);
  });
  ipcMain.handle("session:open", async (_event, sessionPath: string) => pi.openSession(sessionPath));
  ipcMain.handle("session:continue", async (_event, cwd: string) => pi.continueSession(cwd));
  ipcMain.handle("session:listSaved", async (_event, cwd?: string) => pi.listSavedSessions(cwd));
  ipcMain.handle("session:rename", async (_event, sessionId: string, name: string) => pi.renameSession(sessionId, name));
  ipcMain.handle("session:renameSaved", async (_event, sessionPath: string, name: string) =>
    pi.renameSavedSession(sessionPath, name),
  );
  ipcMain.handle("session:delete", async (_event, sessionId: string) => pi.deleteSession(sessionId));
  ipcMain.handle("session:deleteSaved", async (_event, sessionPath: string) => pi.deleteSaved(sessionPath));
  ipcMain.handle("session:dispose", async (_event, sessionId: string) => pi.disposeSession(sessionId));
  ipcMain.handle(
    "session:prompt",
    async (_event, sessionId: string, text: string, images?: Attachment[], steer?: boolean) =>
      pi.prompt(sessionId, text, images ?? [], steer ?? false),
  );
  ipcMain.handle(
    "session:queueEdit",
    async (_event, sessionId: string, kind: "steer" | "followUp", index: number, action?: "edit" | "remove" | "run") =>
      pi.queueEdit(sessionId, kind, index, action ?? "edit"),
  );
  ipcMain.handle("session:abort", async (_event, sessionId: string) => pi.abort(sessionId));
  ipcMain.handle("session:compact", async (_event, sessionId: string) => pi.compact(sessionId));
  ipcMain.handle("session:stats", async (_event, sessionId: string) => pi.getStats(sessionId));
  ipcMain.handle("session:setModel", async (_event, sessionId: string, providerId: string, modelId: string) =>
    pi.setModel(sessionId, providerId, modelId),
  );
  ipcMain.handle("session:setThinking", async (_event, sessionId: string, level: string) =>
    pi.setThinking(sessionId, level),
  );
  ipcMain.handle("session:getAll", async () => pi.getSessions());
  ipcMain.handle("session:getMessages", async (_event, sessionId: string) => pi.getMessages(sessionId));
  ipcMain.handle("session:syncMarker", async (_event, sessionId: string, stage?: "user" | "turn") => {
    await pi.syncMarker(sessionId, stage);
  });
  ipcMain.handle("session:watch", async (_event, sessionId: string) => {
    pi.watchSession(sessionId, () => {
      void pi.resyncFromFile(sessionId).catch(() => {});
      for (const window of BrowserWindow.getAllWindows()) {
        window.webContents.send("session:external", sessionId);
      }
    });
  });
  ipcMain.handle("session:resync", async (_event, sessionId: string) => pi.resyncFromFile(sessionId));
  ipcMain.handle("session:tree", async (_event, sessionId: string) => pi.getTree(sessionId));
  ipcMain.handle("session:export", async (_event, sessionId: string, outputPath: string) =>
    pi.exportSession(sessionId, outputPath),
  );
  ipcMain.handle("session:fork", async (_event, sessionId: string) => pi.forkSession(sessionId));
  ipcMain.handle("trust:check", async (_event, cwd: string) => pi.trustCheck(cwd));
  ipcMain.handle("trust:set", async (_event, cwd: string, trusted: boolean) => pi.trustSet(cwd, trusted));
  ipcMain.handle("models:list", async () => pi.listModels());
  ipcMain.handle("auth:providers", async () => pi.authProviders());
  ipcMain.handle("auth:setApiKey", async (_event, providerId: string, key: string) => pi.authSetApiKey(providerId, key));
  ipcMain.handle("auth:logout", async (_event, providerId: string) => pi.authLogout(providerId));
}
