import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { app, BrowserWindow, Menu, nativeImage, screen, shell } from "electron";
import { cpSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { agentSettingsPath, agentSyncPackageDir, STUDIO_PATHS } from "./constants/paths.js";
import { WINDOW_CONFIG } from "./constants/window.js";
import { scheduleDevAutomation } from "./dev/autosmoke.js";
import { registerAllIpc } from "./ipc/register-ipc.js";
import { McpService } from "./services/mcp-service.js";
import { PiService } from "./services/pi-service.js";
import { SkillService } from "./services/skill-service.js";
import { TerminalService } from "./services/terminal-service.js";
import { UpdateService } from "./services/update-service.js";
import { FileJsonStore } from "./utils/json-store.js";
import { isSafeExternalUrl } from "./utils/url.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const agentDir = getAgentDir();

const configStore = new FileJsonStore(STUDIO_PATHS.CONFIG_FILE);
const settingsStore = new FileJsonStore(agentSettingsPath(agentDir));
const skills = new SkillService(agentDir);
const pi = new PiService(skills, configStore);
const mcp = new McpService(agentDir);
const updates = new UpdateService(agentDir, path.resolve(__dirname, "..", "..", ".."));
const terminals = new TerminalService();

let win: BrowserWindow | null = null;

function migrateLegacyStateDir(): void {
  if (existsSync(STUDIO_PATHS.LEGACY_GUI_DIR) && !existsSync(STUDIO_PATHS.GUI_DIR)) {
    try {
      renameSync(STUDIO_PATHS.LEGACY_GUI_DIR, STUDIO_PATHS.GUI_DIR);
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
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.max(
    WINDOW_CONFIG.MIN_WIDTH,
    Math.round(workArea.width * (WINDOW_CONFIG.REF_WINDOW_WIDTH / WINDOW_CONFIG.REF_DISPLAY_WIDTH)),
  );
  const height = Math.max(
    WINDOW_CONFIG.MIN_HEIGHT,
    Math.round(workArea.height * (WINDOW_CONFIG.REF_WINDOW_HEIGHT / WINDOW_CONFIG.REF_DISPLAY_HEIGHT)),
  );
  const icon = appIcon();
  win = new BrowserWindow({
    width,
    height,
    minWidth: WINDOW_CONFIG.MIN_WIDTH,
    minHeight: WINDOW_CONFIG.MIN_HEIGHT,
    title: WINDOW_CONFIG.APP_NAME,
    icon,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      // sandbox: true requires a CJS preload; ours is ESM (package type: module).
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  if (icon) win.setIcon(icon);

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  const appEntry = devUrl ?? path.join(__dirname, "../dist/index.html");
  const isAppUrl = (url: string): boolean =>
    devUrl ? url.startsWith(devUrl) : url.startsWith(`file://${appEntry.replace(/\\/g, "/")}`);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url).catch(() => undefined);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    if (isSafeExternalUrl(url)) void shell.openExternal(url).catch(() => undefined);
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

function bindServiceEvents(): void {
  terminals.bindEmit((tabId, event, payload) => {
    win?.webContents.send("term:event", { tabId, event, payload });
  });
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
  pi.onUiRequest((_sessionId, payload) => {
    win?.webContents.send("pi:extUi", payload);
  });
}

/** Install the pi-studio-sync extension into the pi agent dir and register it in settings.json. */
function ensureSyncPackage(): void {
  const dest = agentSyncPackageDir(agentDir);
  const bundled = app.isPackaged
    ? path.join(process.resourcesPath, STUDIO_PATHS.SYNC_PACKAGE_NAME)
    : path.join(__dirname, "..", "..", "..", "packages", STUDIO_PATHS.SYNC_PACKAGE_NAME);
  if (existsSync(bundled)) {
    try {
      cpSync(bundled, dest, { recursive: true });
    } catch {
      // keep going without the sync bridge
    }
  }
  if (!existsSync(path.join(dest, "index.ts"))) return;
  const settingsPath = agentSettingsPath(agentDir);
  try {
    const settings = existsSync(settingsPath) ? JSON.parse(readFileSync(settingsPath, "utf8")) : {};
    const packages: string[] = Array.isArray(settings.packages) ? settings.packages : [];
    if (!packages.some((p) => typeof p === "string" && p.replaceAll("\\", "/").endsWith(STUDIO_PATHS.SYNC_PACKAGE_NAME))) {
      packages.push(dest);
      settings.packages = packages;
      writeFileSync(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
    }
  } catch {
    // settings unreadable — sync bridge simply won't load
  }
}

migrateLegacyStateDir();
bindServiceEvents();
scheduleDevAutomation(pi, () => win, __dirname);

app.whenReady().then(() => {
  ensureSyncPackage();
  Menu.setApplicationMenu(null);
  app.setName(WINDOW_CONFIG.APP_NAME);
  app.setAppUserModelId(WINDOW_CONFIG.APP_USER_MODEL_ID);
  registerAllIpc({ pi, skills, mcp, updates, terminals, configStore, settingsStore });
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  terminals.killAll();
  if (process.platform !== "darwin") app.quit();
});
