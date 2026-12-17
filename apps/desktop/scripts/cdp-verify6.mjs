// Verify: provider auth section, session drag reference, Ctrl+Enter steer, terminal tab.
const list = await fetch("http://127.0.0.1:9222/json/list").then((r) => r.json());
const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
});
const send = (m, p = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
await new Promise((r) => ws.addEventListener("open", r));
await send("Page.enable");
const evalJs = async (e) => (await send("Runtime.evaluate", { expression: e, returnByValue: true })).result?.result?.value;
const shot = async (n) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  const { writeFileSync } = await import("node:fs");
  writeFileSync(n, Buffer.from(r.result.data, "base64"));
  console.log("shot", n);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- 1. provider auth in settings
await evalJs(`window.__piGuiTest.openSettings ? window.__piGuiTest.openSettings() : document.querySelector(".settings-btn, [title=설정]")?.click()`);
await sleep(1200);
console.log("provider rows:", await evalJs(`[...document.querySelectorAll(".provider-row")].slice(0, 4).map(r => r.textContent.trim().slice(0, 60))`));
await shot("C:/Workspace/pi/pi-gui/screenshots/v11-auth.png");
// api key flow for basalt-local
await evalJs(`(() => {
  const rows = [...document.querySelectorAll(".provider-row")];
  const row = rows.find(r => r.textContent.includes("basalt-local"));
  row?.querySelectorAll("button")[1]?.click();
})()`);
await sleep(400);
await evalJs(`(() => {
  const input = document.querySelector(".api-key-row input");
  if (!input) return;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(input, "sk-test-key-123");
  input.dispatchEvent(new Event("input", { bubbles: true }));
})()`);
await evalJs(`[...document.querySelectorAll(".api-key-row button")][0]?.click()`);
await sleep(800);
console.log("basalt-local connected now:", await evalJs(`[...document.querySelectorAll(".provider-row")].find(r => r.textContent.includes("basalt-local"))?.textContent.includes("연결됨")`));
await evalJs(`[...document.querySelectorAll(".provider-row")].find(r => r.textContent.includes("basalt-local"))?.querySelectorAll("button")[2]?.click()`);
await sleep(800);
console.log("basalt-local after logout:", await evalJs(`[...document.querySelectorAll(".provider-row")].find(r => r.textContent.includes("basalt-local"))?.textContent.includes("미연결")`));
// close settings
await evalJs(`document.querySelector(".modal-backdrop")?.dispatchEvent(new MouseEvent("click", { bubbles: true }))`);
await sleep(400);

// --- 2. drag a saved session into the chat as reference
await evalJs(`window.__piGuiTest.expandSaved()`);
await sleep(600);
const dragResult = await evalJs(`(() => {
  const row = document.querySelector(".session-row");
  if (!row) return "no saved row";
  const dt = new DataTransfer();
  row.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }));
  const main = document.querySelector(".main");
  main.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
  return "dropped";
})()`);
console.log("drag:", dragResult);
await sleep(500);
console.log("session chips:", await evalJs(`[...document.querySelectorAll(".attachment-chip")].map(c => c.textContent.trim())`));
await shot("C:/Workspace/pi/pi-gui/screenshots/v11-sessionref.png");

// --- 3. Ctrl+Enter steer while busy
await evalJs(`window.__piGuiTest.typeText("bash 도구로 'sleep 12' 실행 후 요약")`);
await evalJs(`window.__piGuiTest.send()`);
await sleep(4000);
const busyNow = await evalJs(`[...document.querySelectorAll(".topbar span")].some(s => s.textContent.includes("실행 중"))`);
console.log("busy before steer:", busyNow);
await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 2 });
await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 2 });
await sleep(1200);
console.log("steer notice:", await evalJs(`document.querySelector(".error-toast-msg")?.textContent ?? "(none)"`));

// --- 4. terminal tab
await sleep(1000);
await evalJs(`[...document.querySelectorAll(".topbar-controls button")].find(b => b.textContent.includes("⌨"))?.click()`);
await sleep(4000);
console.log("term panel:", await evalJs(`!!document.querySelector(".term-panel")`));
console.log("term tabs:", await evalJs(`[...document.querySelectorAll(".term-tab")].map(t => t.textContent)`));
console.log("xterm rows:", await evalJs(`document.querySelectorAll(".term-pane .xterm-rows > div").length`));
await shot("C:/Workspace/pi/pi-gui/screenshots/v11-terminal.png");
// wait for settle then close terminal
for (let i = 0; i < 60; i++) {
  const running = await evalJs(`[...document.querySelectorAll(".topbar span")].some(s => s.textContent.includes("실행 중"))`);
  if (!running) break;
  await sleep(500);
}
await shot("C:/Workspace/pi/pi-gui/screenshots/v11-terminal2.png");
ws.close();
process.exit(0);