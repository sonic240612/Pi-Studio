// Live verification: free scroll, tool-run indicator, Ctrl+T/Ctrl+O, follow-up queue.
const list = await fetch("http://127.0.0.1:9222/json/list").then((r) => r.json());
const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
if (!page) throw new Error("no page target");
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const mid = ++id;
    pending.set(mid, resolve);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
await new Promise((r) => ws.addEventListener("open", r));
await send("Page.enable");
await send("Runtime.enable");
const evalJs = async (expr) => {
  const res = await send("Runtime.evaluate", { expression: expr, returnByValue: true });
  if (res.result?.exceptionDetails) console.log("JS ERROR:", JSON.stringify(res.result.exceptionDetails).slice(0, 300));
  return res.result?.result?.value;
};
const shot = async (name) => {
  const res = await send("Page.captureScreenshot", { format: "png" });
  const { writeFileSync } = await import("node:fs");
  writeFileSync(name, Buffer.from(res.result.data, "base64"));
  console.log("shot", name);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const key = async (code, vk) => {
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: code, code, windowsVirtualKeyCode: vk, modifiers: 2 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: code, code, windowsVirtualKeyCode: vk, modifiers: 2 });
};
const scrollPos = () =>
  evalJs(`(() => { const el = document.querySelector(".chat-scroll"); return el ? el.scrollTop : -1; })()`);
const waitBusy = async (maxMs = 90000) => {
  for (let i = 0; i < maxMs / 500; i++) {
    const busy = await evalJs(`document.querySelector(".stop-btn, .composer-card button[type=submit]")?.textContent ?? ""`);
    const running = await evalJs(`!!document.querySelector(".tool-running")`);
    const settled = await evalJs(`(() => { const b = [...document.querySelectorAll(".topbar span")].some(s => s.textContent.includes("실행 중")); return !b; })()`);
    if (settled && !running) return true;
    await sleep(500);
  }
  return false;
};

// --- Test 1+2+3: run a slow-tool prompt, scroll up mid-stream, check indicators & hotkeys.
await evalJs(`window.__piGuiTest.typeText("bash 도구로 'sleep 10 && echo Q-OK' 실행하고 한국어로 결과 요약. thinking은 길게.")`);
await evalJs(`window.__piGuiTest.send()`);
await sleep(4000);
await evalJs(`document.querySelector(".chat-scroll").scrollTo({ top: 0 })`);
await sleep(1500);
console.log("T1 scroll top after 1.5s (expect ~0):", await scrollPos());
await shot("C:/Workspace/pi/pi-gui/screenshots/v2-scroll.png");
// wait until tool actually running
for (let i = 0; i < 40; i++) {
  if (await evalJs(`!!document.querySelector(".tool-running")`)) break;
  await sleep(500);
}
const running = await evalJs(`!!document.querySelector(".tool-running")`);
console.log("T2 tool-running indicator visible:", running);
await shot("C:/Workspace/pi/pi-gui/screenshots/v2-toolrun.png");
// Ctrl+T collapse thinking (currently open because busy), Ctrl+O collapse tools (open because running)
await key("t", 84);
await sleep(400);
const thinkingOpenAfter = await evalJs(`document.querySelector(".thinking-line")?.open ?? null`);
console.log("T3 thinking open after Ctrl+T (expect false):", thinkingOpenAfter);
await key("t", 84);
await sleep(300);
console.log("T3 thinking open after Ctrl+T again (expect true):", await evalJs(`document.querySelector(".thinking-line")?.open ?? null`));
await key("o", 79);
await sleep(400);
console.log("T3 tool open after Ctrl+O (expect false):", await evalJs(`document.querySelector(".tool-pill")?.open ?? null`));
await key("o", 79);
await sleep(300);
console.log("T3 tool open after Ctrl+O again (expect true):", await evalJs(`document.querySelector(".tool-pill")?.open ?? null`));

// --- Test 4: queue a follow-up while busy.
console.log("busy now:", await evalJs(`[...document.querySelectorAll(".topbar span")].some(s => s.textContent.includes("실행 중"))`));
await evalJs(`window.__piGuiTest.typeText("큐 테스트: 1+1은?")`);
await evalJs(`window.__piGuiTest.send()`);
await sleep(800);
console.log("T4 queue chips:", await evalJs(`[...document.querySelectorAll(".queue-chip")].map(c => c.textContent)`));
console.log("T4 queued badge on bubble:", await evalJs(`document.querySelectorAll(".queue-badge").length`));
await shot("C:/Workspace/pi/pi-gui/screenshots/v2-queue.png");
await waitBusy();
await sleep(1500);
console.log("T4 queue cleared after settle:", await evalJs(`document.querySelectorAll(".queue-chip").length`));
console.log("T4 queued badges cleared:", await evalJs(`document.querySelectorAll(".queue-badge").length`));
const lastUser = await evalJs(`[...document.querySelectorAll(".bubble-user")].pop()?.textContent ?? ""`);
console.log("T4 last user bubble:", lastUser);
await shot("C:/Workspace/pi/pi-gui/screenshots/v2-after-queue.png");
ws.close();
process.exit(0);