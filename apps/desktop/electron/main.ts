import { app, BrowserWindow, ipcMain, Menu, nativeImage, screen, shell } from "electron";
import path from "node:path";
import os from "node:os";
import { existsSync, renameSync, readFileSync, writeFileSync, cpSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { McpService } from "./services/mcp-service.js";
import { PiService } from "./services/pi-service.js";
import { SkillService } from "./services/skill-service.js";
import { UpdateService } from "./services/update-service.js";
import { TerminalService } from "./services/terminal-service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const skills = new SkillService();
const pi = new PiService(skills);
const mcp = new McpService();
const updates = new UpdateService(getAgentDir(), path.resolve(__dirname, "..", "..", ".."));
const terminals = new TerminalService();
terminals.bindEmit((tabId, event, payload) => {
  win?.webContents.send("term:event", { tabId, event, payload });
});
let win: BrowserWindow | null = null;

// Migrate legacy GUI state directory (~/.pi-gui) to ~/.pi-studio.
{
  const legacy = path.join(os.homedir(), ".pi-gui");
  const current = path.join(os.homedir(), ".pi-studio");
  if (existsSync(legacy) && !existsSync(current)) {
    try {
      renameSync(legacy, current);
    } catch {
      // keep going with whichever directory exists
    }
  }
}

function appIcon(): Electron.NativeImage | undefined {
  const candidates = [
    path.join(__dirname, "../build/icon.png"),
    path.join(process.resourcesPath ?? "", "icon.png"),
  ];
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) {
      const image = nativeImage.createFromPath(candidate);
      if (!image.isEmpty()) return image;
    }
  }
  return undefined;
}

function createWindow(): void {
  // Size follows the display: anchored at 1500x950 on a 1920x1080 work area,
  // scaled per-axis by the same ratios on any other resolution.
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.max(950, Math.round(workArea.width * (1500 / 1920)));
  const height = Math.max(640, Math.round(workArea.height * (950 / 1080)));
  win = new BrowserWindow({
    width,
    height,
    // 예시 스크린샷(size-example 1.png) 크기 이하로 줄지 않도록 하한선.
    // 사이드바 고정폭 264px 기준으로 환산한 실제 창 크기 ≈ 950x640.
    minWidth: 950,
    minHeight: 640,
    title: "Pi Studio",
    icon: appIcon(),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      // sandbox: true requires a CJS preload; ours is ESM (package type: module).
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const icon = appIcon();
  if (icon) win.setIcon(icon);
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  const appEntry = devUrl ?? path.join(__dirname, "../dist/index.html");
  const isAppUrl = (url: string): boolean =>
    devUrl ? url.startsWith(devUrl) : url.startsWith(`file://${appEntry.replace(/\\/g, "/")}`);
  // Links must never open inside the app: popups and navigations go external.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url).catch(() => undefined);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url).catch(() => undefined);
  });
  if (devUrl) {
    void win.loadURL(devUrl);
    win.webContents.openDevTools({ mode: "detach" });
  } else {
    void win.loadFile(appEntry);
  }
  win.on("closed", () => {
    win = null;
  });
  win.webContents.on("console-message", (_event, level, message, line, sourceId) => {
    console.log(`[renderer:${level}] ${message} (${sourceId}:${line})`);
  });
  win.webContents.on("render-process-gone", (_event, details) => {
    console.log("[renderer gone]", JSON.stringify(details));
  });
}

pi.onEvent((sessionId, event) => {
  if (event.type === "agent_settled") console.log(`[pi-studio] agent_settled session=${sessionId}`);
  win?.webContents.send("pi:event", { sessionId, event });
});

pi.onNotice((sessionId, message, type) => {
  win?.webContents.send("pi:notice", { sessionId, message, type });
});

pi.onExtCustom((sessionId, lines) => {
  win?.webContents.send("pi:extCustom", { sessionId, lines });
});

pi.onUiRequest((sessionId, payload) => {
  win?.webContents.send("pi:extUi", payload);
});

/** Resolve screenshot env paths against the desktop app dir so relative paths don't depend on launch cwd. */
const resolveShotPath = (p: string): string => (path.isAbsolute(p) ? p : path.resolve(__dirname, "..", p));

if (process.env.PI_GUI_AUTOSMOKE) {
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  setTimeout(() => {
    void (async () => {
      const spec = process.env.PI_GUI_MODEL;
      const cwd = process.env.USERPROFILE ?? process.cwd();
      const taskCwd = process.env.PI_GUI_EVID_CWD ?? path.resolve(__dirname, "../../..");
      const a = await pi.createSession(taskCwd, spec);
      const b = await pi.createSession(cwd, spec);
      console.log(`[pi-studio] autosmoke: A=${a.meta?.sessionId} B=${b.meta?.sessionId}`);
      if (!a.meta || !b.meta) return;
      const ra = await pi.prompt(
        a.meta.sessionId,
        "read 도구로 이 디렉토리의 package.json 파일을 읽고, 한국어 마크다운으로 요약해줘: # 제목, 그 아래 - 목록 3개, 그리고 코드 블록 예시 하나.",
      );
      const rb = await pi.prompt(b.meta.sessionId, "Reply with exactly: SESSION-B-OK");
      console.log("[pi-studio] autosmoke: promptA", JSON.stringify(ra), "promptB", JSON.stringify(rb));
      // Wait for both runs to settle.
      for (let i = 0; i < 240; i++) {
        const metas = pi.getSessions();
        if (metas.every((m) => !m.busy)) break;
        await sleep(500);
      }
      console.log(
        "[pi-studio] autosmoke: sessions",
        JSON.stringify(pi.getSessions().map((m) => ({ id: m.sessionId.slice(0, 8), busy: m.busy, msgs: m.messageCount }))),
      );
      // M4 paste flow: attach an image to the boot session and ask about its color.
      const boot = pi.getSessions()[0];
      if (boot && win) {
        win.webContents.send("pi:activate", boot.sessionId);
        await sleep(800);
        const redPng =
          "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
        await win.webContents.executeJavaScript(`window.__piGuiTest.pasteImage(${JSON.stringify(redPng)})`);
        await sleep(300);
        await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("이 이미지의 색을 한 단어로 답해")`);
        await win.webContents.executeJavaScript(`window.__piGuiTest.send()`);
        for (let i = 0; i < 240; i++) {
          const meta = pi.getSessions().find((m) => m.sessionId === boot.sessionId);
          if (meta && !meta.busy && meta.messageCount > 1) break;
          await sleep(500);
        }
        console.log("[pi-studio] autosmoke: paste flow done, boot msgs:", boot.sessionId);
      }
      // M8: show the main chat (session A with tool card + markdown) in the final screenshot.
      if (win && a.meta) {
        win.webContents.send("pi:activate", a.meta.sessionId);
        await sleep(1500);
        // Open the model picker and the saved-session group list for the screenshot.
        try {
          await win.webContents.executeJavaScript(`document.querySelector(".model-btn")?.click()`);
        } catch (err) {
          console.log("[pi-studio] ui step model-btn failed:", String(err));
        }
        await sleep(300);
        try {
          await win.webContents.executeJavaScript(`window.__piGuiTest.expandSaved()`);
        } catch (err) {
          console.log("[pi-studio] ui step expandSaved failed:", String(err));
        }
        await sleep(300);
        try {
          await win.webContents.executeJavaScript(`window.__piGuiTest.forceHover()`);
        } catch (err) {
          console.log("[pi-studio] ui step forceHover failed:", String(err));
        }
        await sleep(400);
        try {
          await win.webContents.executeJavaScript(`window.__piGuiTest.collapseFolder(document.querySelector(".folder-group")?.textContent?.trim() ?? "")`);
        } catch (err) {
          console.log("[pi-studio] ui step collapseFolder failed:", String(err));
        }
        await sleep(300);
        try {
          await win.webContents.executeJavaScript(`window.__piGuiTest.showSavedTooltip()`);
        } catch (err) {
          console.log("[pi-studio] ui step showSavedTooltip failed:", String(err));
        }
        await sleep(300);
        try {
          await win.webContents.executeJavaScript(`window.__piGuiTest.openSettings()`);
        } catch (err) {
          console.log("[pi-studio] ui step openSettings failed:", String(err));
        }
        await sleep(500);
        try {
          await win.webContents.executeJavaScript(`document.querySelector(".settings-btn")?.click()`);
        } catch (err) {
          console.log("[pi-studio] ui step settings dropdown failed:", String(err));
        }
        await sleep(400);
      }
      if (process.env.PI_GUI_SHOT && win) {
        await sleep(1000);
        const image = await win.webContents.capturePage();
        const target = resolveShotPath(process.env.PI_GUI_SHOT);
        const { default: fs } = await import("node:fs/promises");
        await fs.writeFile(target, image.toPNG());
        console.log("[pi-studio] screenshot saved:", target);
      }
    })().catch((err) => console.error("[pi-studio] autosmoke failed:", err));
  }, 4000);
}

if (process.env.PI_GUI_UIEVID) {
  const sleep2 = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  setTimeout(() => {
    void (async () => {
      if (!win) return;
      const spec = process.env.PI_GUI_MODEL;
      const a = await pi.createSession(process.env.PI_GUI_EVID_CWD ?? path.resolve(__dirname, "../../.."), spec);
      if (a.meta) {
        win.webContents.send("pi:activate", a.meta.sessionId);
        await sleep2(1000);
      }
      const shot = async (envKey: string): Promise<void> => {
        const target = process.env[envKey] ? resolveShotPath(process.env[envKey]) : null;
        if (!target || !win) return;
        const image = await win.webContents.capturePage();
        const { default: fs } = await import("node:fs/promises");
        await fs.writeFile(target, image.toPNG());
        console.log(`[pi-studio] uievid screenshot saved: ${target}`);
      };
      // Shot 1: saved sessions expanded + sort menu open.
      await win.webContents.executeJavaScript(`window.__piGuiTest.expandSaved()`);
      await sleep2(400);
      await win.webContents.executeJavaScript(`document.querySelector(".saved-view-btn")?.click()`);
      await sleep2(400);
      await shot("PI_GUI_SHOT1");
      // Shot 2: close menu, error toast + thinking picker open.
      await win.webContents.executeJavaScript(`document.querySelector(".saved-view-btn")?.click()`);
      await sleep2(200);
      const demoPath = `${getAgentDir()}\\sessions\\--example-project--\\2026-12-15T12-04-02-639Z_01a27996-99ce-764a-8b14-1d820427677f.jsonl`;
      await win.webContents.executeJavaScript(
        `window.__piGuiTest.showError(${JSON.stringify(`오류: Deleted session state but file removal failed: Error: ENOENT: no such file or directory, lstat '${demoPath}'`)})`,
      );
      await win.webContents.executeJavaScript(`document.querySelector(".thinking-btn")?.click()`);
      await sleep2(500);
      await shot("PI_GUI_SHOT2");
      // Shot 3: slash command autocomplete menu.
      await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("/")`);
      await sleep2(400);
      await shot("PI_GUI_SHOT3");
      // Shot 4: settings modal with extended pi settings.
      await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("")`);
      await win.webContents.executeJavaScript(`window.__piGuiTest.openSettings()`);
      await sleep2(600);
      await shot("PI_GUI_SHOT4");
      if (process.env.PI_GUI_STREAMTEST) {
        // Close modals/panels, send a thinking-heavy prompt, sample the DOM while streaming.
        await win.webContents.executeJavaScript(`document.querySelector(".modal-backdrop")?.click()`);
        await win.webContents.executeJavaScript(`document.querySelector(".thinking-btn")?.click()`);
        await sleep2(200);
        await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("24*17을 THINKING으로 차근차근 계산하고 최종 답만 짧게 말해")`);
        await win.webContents.executeJavaScript(`window.__piGuiTest.send()`);
        for (let i = 0; i < 40; i++) {
          await sleep2(300);
          const sample = await win.webContents.executeJavaScript(`(() => {
            const think = document.querySelector("details.thinking-line pre");
            const md = document.querySelector(".markdown");
            return JSON.stringify({
              t: Date.now(),
              thinkOpen: document.querySelector("details.thinking-line")?.open ?? null,
              thinkLen: think ? think.textContent.length : 0,
              mdLen: md ? md.textContent.length : 0,
            });
          })()`);
          console.log(`[streamtest] ${sample}`);
        }
        await shot("PI_GUI_SHOT5");
        if (process.env.PI_GUI_SHOT6) {
          // Prompt history: ArrowUp recalls the last sent message.
          await win.webContents.executeJavaScript(`(() => {
            const ta = document.querySelector("textarea");
            ta.focus();
            ta.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
          })()`);
          await sleep2(300);
          // Force-show hover actions on the user bubble for the screenshot.
          await win.webContents.executeJavaScript(`document.querySelector(".row-user .msg-actions")?.style.setProperty("opacity", "1", "important")`);
          await sleep2(200);
          await shot("PI_GUI_SHOT6");
        }
        if (process.env.PI_GUI_CMDTEST) {
          // Argument autocomplete: "/thinking h" should suggest levels.
          await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("/thinking h")`);
          await sleep2(400);
          const dbg = await win.webContents.executeJavaScript(`JSON.stringify({
            menu: !!document.querySelector(".slash-menu"),
            input: document.querySelector("textarea")?.value,
            items: [...document.querySelectorAll(".slash-item")].map((el) => el.textContent),
          })`);
          console.log("[cmdtest] debug:", dbg);
          await shot("PI_GUI_SHOT8");
          // Run an installed extension command through the GUI path.
          await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("/goal-list")`);
          await win.webContents.executeJavaScript(`window.__piGuiTest.send()`);
          await sleep2(4000);
          await shot("PI_GUI_SHOT7");
          // Extension argument completions: "/tcmd 옵" should suggest 테스트 옵션.
          await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("/tcmd 옵")`);
          await sleep2(1800);
          const dbgArg = await win.webContents.executeJavaScript(`JSON.stringify({
            items: [...document.querySelectorAll(".slash-item")].map((el) => el.textContent),
          })`);
          console.log("[cmdtest] ext-arg-complete:", dbgArg);
          // ui.custom overlay wizard: selection moves with raw arrow sequences.
          await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("/tcmd 데모")`);
          await win.webContents.executeJavaScript(`window.__piGuiTest.send()`);
          await sleep2(1500);
          const linesOf = `document.querySelector(".ext-custom-lines")?.textContent ?? null`;
          const l1 = await win.webContents.executeJavaScript(`JSON.stringify({ modal: !!document.querySelector(".ext-custom-modal"), lines: ${linesOf} })`);
          console.log("[cmdtest] wizard-open:", l1);
          await win.webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))`);
          await sleep2(500);
          const l2 = await win.webContents.executeJavaScript(`JSON.stringify({ lines: ${linesOf} })`);
          console.log("[cmdtest] wizard-down1:", l2);
          await win.webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))`);
          await sleep2(500);
          const l3 = await win.webContents.executeJavaScript(`JSON.stringify({ lines: ${linesOf} })`);
          console.log("[cmdtest] wizard-down2:", l3);
          await shot("PI_GUI_SHOT9");
          await win.webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))`);
          await sleep2(1000);
          const dbg3 = await win.webContents.executeJavaScript(`JSON.stringify({
            modalGone: !document.querySelector(".ext-custom-modal"),
            notice: document.querySelector(".error-toast-msg")?.textContent ?? null,
          })`);
          console.log("[cmdtest] wizard-enter:", dbg3);
          await shot("PI_GUI_SHOT10");
          // Real goal flow: create a goal directly, then /goal opens the replace/resume overlay.
          await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("/goal-direct 테스트 목표 검증")`);
          await win.webContents.executeJavaScript(`window.__piGuiTest.send()`);
          await sleep2(3000);
          await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("/goal")`);
          await win.webContents.executeJavaScript(`window.__piGuiTest.send()`);
          await sleep2(2000);
          const dbg4 = await win.webContents.executeJavaScript(`JSON.stringify({
            modal: !!document.querySelector(".ext-custom-modal"),
            lines: document.querySelector(".ext-custom-lines")?.textContent?.slice(0, 300) ?? null,
          })`);
          console.log("[cmdtest] goal-overlay:", dbg4);
          await shot("PI_GUI_SHOT11");
          // ArrowDown should move the selection marker inside the overlay.
          await win.webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))`);
          await sleep2(800);
          const dbg5 = await win.webContents.executeJavaScript(`JSON.stringify({
            lines: document.querySelector(".ext-custom-lines")?.textContent?.slice(0, 300) ?? null,
          })`);
          console.log("[cmdtest] goal-after-arrowdown:", dbg5);
          await shot("PI_GUI_SHOT12");
          // Escape cancels the overlay.
          await win.webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
          await sleep2(800);
          const dbg6 = await win.webContents.executeJavaScript(`JSON.stringify({
            modalGone: !document.querySelector(".ext-custom-modal"),
          })`);
          console.log("[cmdtest] goal-after-escape:", dbg6);
          await shot("PI_GUI_SHOT13");
        }
      }
      app.quit();
    })().catch((err) => console.error("[pi-studio] uievid failed:", err));
  }, 4000);
}

function registerIpc(): void {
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
  ipcMain.handle("session:renameSaved", async (_event, sessionPath: string, name: string) => pi.renameSavedSession(sessionPath, name));
  ipcMain.handle("session:delete", async (_event, sessionId: string) => pi.deleteSession(sessionId));
  ipcMain.handle("session:deleteSaved", async (_event, sessionPath: string) => pi.deleteSaved(sessionPath));
  ipcMain.handle("session:dispose", async (_event, sessionId: string) => pi.disposeSession(sessionId));
  ipcMain.handle(
    "session:prompt",
    async (_event, sessionId: string, text: string, images?: Array<{ data: string; mimeType: string }>, steer?: boolean) =>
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
      // Pull external (TUI) entries into the GUI session's context; the service
      // skips while the GUI streams, and the renderer applies the view refresh.
      void pi.resyncFromFile(sessionId).catch(() => {});
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send("session:external", sessionId);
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
  ipcMain.handle("dialog:pickDir", async () => pi.pickDir());
  ipcMain.handle("dialog:saveHtml", async () => {
    const { dialog } = await import("electron");
    const result = await dialog.showSaveDialog({
      defaultPath: "pi-session.html",
      filters: [{ name: "HTML", extensions: ["html"] }],
    });
    return result.canceled ? null : result.filePath;
  });
  ipcMain.handle("gui:config", async (_event, patch: Record<string, unknown>) => {
    const { mkdir, readFile, writeFile } = await import("node:fs/promises");
    const file = path.join(process.env.USERPROFILE ?? os.homedir(), ".pi-studio", "config.json");
    let current: Record<string, unknown> = {};
    try {
      current = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
    } catch {
      current = {};
    }
    const next = { ...current, ...patch };
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(next, null, 2));
    return next;
  });
  ipcMain.handle("shell:openPath", async (_event, targetPath: string) => {
    // Directories only: opening an arbitrary file path could launch executables.
    try {
      const { stat } = await import("node:fs/promises");
      if (!targetPath || !(await stat(targetPath)).isDirectory()) {
        return { ok: false, error: `폴더가 아닙니다: ${targetPath}` };
      }
    } catch {
      return { ok: false, error: `폴더가 존재하지 않습니다: ${targetPath}` };
    }
    const error = await shell.openPath(targetPath);
    return error ? { ok: false, error } : { ok: true };
  });
  ipcMain.handle("shell:openExternal", async (_event, url: string) => {
    if (!url || !/^(https?|mailto):/i.test(url)) {
      return { ok: false, error: `지원하지 않는 링크입니다: ${url}` };
    }
    try {
      await shell.openExternal(url);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle("files:pick", async () => {
    const { dialog } = await import("electron");
    const result = await dialog.showOpenDialog({ properties: ["openFile", "multiSelections"] });
    return result.canceled ? [] : result.filePaths;
  });
  ipcMain.handle("files:read", async (_event, filePath: string) => {
    const { readFile, stat } = await import("node:fs/promises");
    const { extname } = await import("node:path");
    if (!filePath || typeof filePath !== "string") return { data: "", mimeType: "application/octet-stream" };
    // Cap size so a huge file cannot blow up renderer memory via base64.
    const info = await stat(filePath).catch(() => null);
    if (!info?.isFile() || info.size > 10 * 1024 * 1024) return { data: "", mimeType: "application/octet-stream" };
    const buffer = await readFile(filePath);
    const ext = extname(filePath).toLowerCase();
    const mimeMap: Record<string, string> = {
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".gif": "image/gif",
      ".webp": "image/webp",
      ".bmp": "image/bmp",
    };
    return { data: buffer.toString("base64"), mimeType: mimeMap[ext] ?? "application/octet-stream" };
  });
  ipcMain.handle("updates:check", async () => updates.check());
  ipcMain.handle("updates:run", async (_event, targets: string[]) => updates.run(targets));
  ipcMain.handle("updates:restart", async () => {
    // The SDK is loaded once per process; a self-update only takes effect
    // (and the update badge only clears) after relaunch.
    app.relaunch();
    app.exit(0);
  });
  ipcMain.handle("auth:providers", async () => pi.authProviders());
  ipcMain.handle("auth:setApiKey", async (_event, providerId: string, key: string) => pi.authSetApiKey(providerId, key));
  ipcMain.handle("auth:logout", async (_event, providerId: string) => pi.authLogout(providerId));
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
  ipcMain.handle("updates:reloadSessions", async () => pi.reloadAll());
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
  ipcMain.handle("mcp:add", async (_event, name: string, spec: { command?: string; args?: string[]; url?: string }) =>
    mcp.add(name, spec),
  );
  ipcMain.handle("mcp:remove", async (_event, name: string) => mcp.remove(name));
  ipcMain.handle("mcp:setEnabled", async (_event, name: string, enabled: boolean) => mcp.setEnabled(name, enabled));
  ipcMain.handle("mcp:status", async () => mcp.status());
  ipcMain.handle("mcp:login", async (_event, name: string) => mcp.login(name));
  ipcMain.handle("mcp:logout", async (_event, name: string) => mcp.logout(name));
  ipcMain.handle("settings:get", async () => {
    const { readFile } = await import("node:fs/promises");
    try {
      return JSON.parse(await readFile(path.join(getAgentDir(), "settings.json"), "utf8")) as Record<string, unknown>;
    } catch {
      return {};
    }
  });
  ipcMain.handle("settings:set", async (_event, patch: Record<string, unknown>) => {
    const { readFile, writeFile, mkdir } = await import("node:fs/promises");
    const file = path.join(getAgentDir(), "settings.json");
    let current: Record<string, unknown> = {};
    try {
      current = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
    } catch {
      current = {};
    }
    const next = { ...current, ...patch };
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(next, null, 2));
    return next;
  });
}

// Install the pi-studio-sync extension (TUI half of the GUI sync bridge) into
// the pi agent dir and register it in settings.json so every pi process loads it.
function ensureSyncPackage(): void {
  const agentDir = getAgentDir();
  const dest = path.join(agentDir, "pi-studio-sync");
  const bundled = app.isPackaged
    ? path.join(process.resourcesPath, "pi-studio-sync")
    : path.join(__dirname, "..", "..", "..", "packages", "pi-studio-sync");
  if (existsSync(bundled)) {
    try {
      // Always refresh: the bridge evolves with the app, and a stale installed
      // copy would miss new marker formats.
      cpSync(bundled, dest, { recursive: true });
    } catch {
      // keep going without the sync bridge
    }
  }
  if (!existsSync(path.join(dest, "index.ts"))) return;
  const settingsPath = path.join(agentDir, "settings.json");
  try {
    const settings = existsSync(settingsPath) ? JSON.parse(readFileSync(settingsPath, "utf8")) : {};
    const packages: string[] = Array.isArray(settings.packages) ? settings.packages : [];
    if (!packages.some((p) => typeof p === "string" && p.replaceAll("\\", "/").endsWith("pi-studio-sync"))) {
      packages.push(dest);
      settings.packages = packages;
      writeFileSync(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
    }
  } catch {
    // settings unreadable — sync bridge simply won't load
  }
}

app.whenReady().then(() => {
  // Install/register the pi-studio-sync extension so the side TUI panel mirrors
  // GUI turns in real time (marker-based injection, see packages/pi-studio-sync).
  ensureSyncPackage();
  // No File/Edit/View/Window application menu — custom UI only.
  Menu.setApplicationMenu(null);
  app.setName("Pi Studio");
  app.setAppUserModelId("dev.pistudio.desktop");
  registerIpc();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  terminals.killAll();
  if (process.platform !== "darwin") app.quit();
});
