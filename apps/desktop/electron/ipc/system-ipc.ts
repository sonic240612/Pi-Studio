import { DEFAULT_BINARY_MIME, IMAGE_MIME_BY_EXT, MAX_ATTACHMENT_BYTES } from "@pi-studio/shared";
import { dialog, ipcMain, shell } from "electron";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { WINDOW_CONFIG } from "../constants/window.js";
import type { JsonKeyValueStore } from "../ports/config-store.js";
import { isSafeExternalUrl } from "../utils/url.js";

export interface SystemIpcDeps {
  configStore: JsonKeyValueStore;
  settingsStore: JsonKeyValueStore;
}

export function registerSystemIpc({ configStore, settingsStore }: SystemIpcDeps): void {
  ipcMain.handle("dialog:pickDir", async () => {
    const result = await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"] });
    if (result.canceled || result.filePaths.length === 0) return null;
    return path.resolve(result.filePaths[0]);
  });

  ipcMain.handle("dialog:saveHtml", async () => {
    const result = await dialog.showSaveDialog({
      defaultPath: WINDOW_CONFIG.DEFAULT_EXPORT_HTML_NAME,
      filters: [{ name: "HTML", extensions: ["html"] }],
    });
    return result.canceled ? null : result.filePath;
  });

  ipcMain.handle("gui:config", async (_event, patch: Record<string, unknown>) => configStore.patch(patch));

  ipcMain.handle("settings:get", async () => settingsStore.read());
  ipcMain.handle("settings:set", async (_event, patch: Record<string, unknown>) => settingsStore.patch(patch));

  ipcMain.handle("shell:openPath", async (_event, targetPath: string) => {
    try {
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
    if (!isSafeExternalUrl(url)) {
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
    const result = await dialog.showOpenDialog({ properties: ["openFile", "multiSelections"] });
    return result.canceled ? [] : result.filePaths;
  });

  ipcMain.handle("files:read", async (_event, filePath: string) => {
    if (!filePath || typeof filePath !== "string") return { data: "", mimeType: DEFAULT_BINARY_MIME };
    const info = await stat(filePath).catch(() => null);
    if (!info?.isFile() || info.size > MAX_ATTACHMENT_BYTES) {
      return { data: "", mimeType: DEFAULT_BINARY_MIME };
    }
    const buffer = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    return {
      data: buffer.toString("base64"),
      mimeType: IMAGE_MIME_BY_EXT[ext] ?? DEFAULT_BINARY_MIME,
    };
  });
}
