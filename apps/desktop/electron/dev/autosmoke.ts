import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { app, type BrowserWindow } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import type { PiService } from "../services/pi-service.js";

const BOOT_DELAY_MS = 4_000;
const POLL_INTERVAL_MS = 500;
const MAX_POLL_STEPS = 240;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function resolveShotPath(baseDir: string, p: string): string {
  return path.isAbsolute(p) ? p : path.resolve(baseDir, "..", p);
}

async function captureToEnvPath(win: BrowserWindow, baseDir: string, envKey: string, label: string): Promise<void> {
  const raw = process.env[envKey];
  if (!raw) return;
  const target = resolveShotPath(baseDir, raw);
  const image = await win.webContents.capturePage();
  await fs.writeFile(target, image.toPNG());
  console.log(`[pi-studio] ${label} screenshot saved: ${target}`);
}

/**
 * Registers dev/QA smoke-test and UI-evidence harnesses when PI_GUI_AUTOSMOKE or
 * PI_GUI_UIEVID env vars are set. Isolated from main.ts so production bootstrap stays clean.
 */
export function scheduleDevAutomation(
  pi: PiService,
  getWindow: () => BrowserWindow | null,
  baseDir: string,
): void {
  if (process.env.PI_GUI_AUTOSMOKE) {
    setTimeout(() => {
      void runAutoSmoke(pi, getWindow, baseDir).catch((err) => console.error("[pi-studio] autosmoke failed:", err));
    }, BOOT_DELAY_MS);
  }
  if (process.env.PI_GUI_UIEVID) {
    setTimeout(() => {
      void runUiEvidence(pi, getWindow, baseDir).catch((err) => console.error("[pi-studio] uievid failed:", err));
    }, BOOT_DELAY_MS);
  }
}

async function runAutoSmoke(
  pi: PiService,
  getWindow: () => BrowserWindow | null,
  baseDir: string,
): Promise<void> {
  const spec = process.env.PI_GUI_MODEL;
  const cwd = process.env.USERPROFILE ?? process.cwd();
  const taskCwd = process.env.PI_GUI_EVID_CWD ?? path.resolve(baseDir, "../../..");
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

  for (let i = 0; i < MAX_POLL_STEPS; i++) {
    if (pi.getSessions().every((m) => !m.busy)) break;
    await sleep(POLL_INTERVAL_MS);
  }
  console.log(
    "[pi-studio] autosmoke: sessions",
    JSON.stringify(pi.getSessions().map((m) => ({ id: m.sessionId.slice(0, 8), busy: m.busy, msgs: m.messageCount }))),
  );

  const win = getWindow();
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
    for (let i = 0; i < MAX_POLL_STEPS; i++) {
      const meta = pi.getSessions().find((m) => m.sessionId === boot.sessionId);
      if (meta && !meta.busy && meta.messageCount > 1) break;
      await sleep(POLL_INTERVAL_MS);
    }
    console.log("[pi-studio] autosmoke: paste flow done, boot msgs:", boot.sessionId);
  }

  if (win && a.meta) {
    win.webContents.send("pi:activate", a.meta.sessionId);
    await sleep(1500);
    const steps: Array<[string, string, number]> = [
      ["model-btn", `document.querySelector(".model-btn")?.click()`, 300],
      ["expandSaved", `window.__piGuiTest.expandSaved()`, 300],
      ["forceHover", `window.__piGuiTest.forceHover()`, 400],
      ["collapseFolder", `window.__piGuiTest.collapseFolder(document.querySelector(".folder-group")?.textContent?.trim() ?? "")`, 300],
      ["showSavedTooltip", `window.__piGuiTest.showSavedTooltip()`, 300],
      ["openSettings", `window.__piGuiTest.openSettings()`, 500],
      ["settings dropdown", `document.querySelector(".settings-btn")?.click()`, 400],
    ];
    for (const [label, script, waitMs] of steps) {
      try {
        await win.webContents.executeJavaScript(script);
      } catch (err) {
        console.log(`[pi-studio] ui step ${label} failed:`, String(err));
      }
      await sleep(waitMs);
    }
  }
  if (win && process.env.PI_GUI_SHOT) {
    await sleep(1000);
    await captureToEnvPath(win, baseDir, "PI_GUI_SHOT", "autosmoke");
  }
}

async function runUiEvidence(
  pi: PiService,
  getWindow: () => BrowserWindow | null,
  baseDir: string,
): Promise<void> {
  const win = getWindow();
  if (!win) return;
  const spec = process.env.PI_GUI_MODEL;
  const a = await pi.createSession(process.env.PI_GUI_EVID_CWD ?? path.resolve(baseDir, "../../.."), spec);
  if (a.meta) {
    win.webContents.send("pi:activate", a.meta.sessionId);
    await sleep(1000);
  }
  const shot = (envKey: string) => captureToEnvPath(win, baseDir, envKey, "uievid");

  await win.webContents.executeJavaScript(`window.__piGuiTest.expandSaved()`);
  await sleep(400);
  await win.webContents.executeJavaScript(`document.querySelector(".saved-view-btn")?.click()`);
  await sleep(400);
  await shot("PI_GUI_SHOT1");

  await win.webContents.executeJavaScript(`document.querySelector(".saved-view-btn")?.click()`);
  await sleep(200);
  const demoPath = `${getAgentDir()}\\sessions\\--example-project--\\2026-12-15T12-04-02-639Z_01a27996-99ce-764a-8b14-1d820427677f.jsonl`;
  await win.webContents.executeJavaScript(
    `window.__piGuiTest.showError(${JSON.stringify(`오류: Deleted session state but file removal failed: Error: ENOENT: no such file or directory, lstat '${demoPath}'`)})`,
  );
  await win.webContents.executeJavaScript(`document.querySelector(".thinking-btn")?.click()`);
  await sleep(500);
  await shot("PI_GUI_SHOT2");

  await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("/")`);
  await sleep(400);
  await shot("PI_GUI_SHOT3");

  await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("")`);
  await win.webContents.executeJavaScript(`window.__piGuiTest.openSettings()`);
  await sleep(600);
  await shot("PI_GUI_SHOT4");

  if (process.env.PI_GUI_STREAMTEST) {
    await win.webContents.executeJavaScript(`document.querySelector(".modal-backdrop")?.click()`);
    await win.webContents.executeJavaScript(`document.querySelector(".thinking-btn")?.click()`);
    await sleep(200);
    await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("24*17을 THINKING으로 차근차근 계산하고 최종 답만 짧게 말해")`);
    await win.webContents.executeJavaScript(`window.__piGuiTest.send()`);
    for (let i = 0; i < 40; i++) {
      await sleep(300);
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
      await win.webContents.executeJavaScript(`(() => {
        const ta = document.querySelector("textarea");
        ta.focus();
        ta.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
      })()`);
      await sleep(300);
      await win.webContents.executeJavaScript(`document.querySelector(".row-user .msg-actions")?.style.setProperty("opacity", "1", "important")`);
      await sleep(200);
      await shot("PI_GUI_SHOT6");
    }
    if (process.env.PI_GUI_CMDTEST) {
      await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("/thinking h")`);
      await sleep(400);
      await shot("PI_GUI_SHOT8");
      await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("/goal-list")`);
      await win.webContents.executeJavaScript(`window.__piGuiTest.send()`);
      await sleep(4000);
      await shot("PI_GUI_SHOT7");
      await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("/tcmd 옵")`);
      await sleep(1800);
      await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("/tcmd 데모")`);
      await win.webContents.executeJavaScript(`window.__piGuiTest.send()`);
      await sleep(1500);
      await win.webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))`);
      await sleep(500);
      await win.webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))`);
      await sleep(500);
      await shot("PI_GUI_SHOT9");
      await win.webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))`);
      await sleep(1000);
      await shot("PI_GUI_SHOT10");
      await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("/goal-direct 테스트 목표 검증")`);
      await win.webContents.executeJavaScript(`window.__piGuiTest.send()`);
      await sleep(3000);
      await win.webContents.executeJavaScript(`window.__piGuiTest.typeText("/goal")`);
      await win.webContents.executeJavaScript(`window.__piGuiTest.send()`);
      await sleep(2000);
      await shot("PI_GUI_SHOT11");
      await win.webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))`);
      await sleep(800);
      await shot("PI_GUI_SHOT12");
      await win.webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
      await sleep(800);
      await shot("PI_GUI_SHOT13");
    }
  }
  app.quit();
}
