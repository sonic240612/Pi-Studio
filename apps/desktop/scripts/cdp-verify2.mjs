// Verify queue redesign: chips only above composer, bubble on dispatch, chip click -> editor.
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
const bubbles = () => evalJs(`[...document.querySelectorAll(".bubble-user")].map(b => b.textContent)`);
const chips = () => evalJs(`[...document.querySelectorAll(".queue-chip")].map(c => c.textContent)`);
const inputVal = () => evalJs(`document.querySelector("textarea")?.value ?? ""`);
const waitIdle = async (maxMs = 120000) => {
  for (let i = 0; i < maxMs / 500; i++) {
    const running = await evalJs(`[...document.querySelectorAll(".topbar span")].some(s => s.textContent.includes("실행 중"))`);
    if (!running) return true;
    await sleep(500);
  }
  return false;
};

await evalJs(`window.__piGuiTest.typeText("bash 도구로 'sleep 6 && echo V3-OK' 실행 후 짧게 요약")`);
await evalJs(`window.__piGuiTest.send()`);
await sleep(2500);
// queue two messages while busy
await evalJs(`window.__piGuiTest.typeText("큐2번: 색은?")`);
await evalJs(`window.__piGuiTest.send()`);
await evalJs(`window.__piGuiTest.typeText("큐3번: 숫자는?")`);
await evalJs(`window.__piGuiTest.send()`);
await sleep(800);
console.log("chips after 2 queued:", await chips());
console.log("bubbles (expect only first prompt):", await bubbles());
await shot("C:/Workspace/pi/pi-gui/screenshots/v3-queued.png");

// click the first chip (큐2번) -> should land in editor, queue keeps 큐3번
await evalJs(`[...document.querySelectorAll(".queue-chip")][0].click()`);
await sleep(600);
console.log("input after chip click (expect 큐2번):", await inputVal());
console.log("chips after click (expect 큐3번 only):", await chips());
// edit it and send back into the queue
await evalJs(`(() => { const ta = document.querySelector("textarea"); const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set; setter.call(ta, "큐2번 수정: 색은 파랑?"); ta.dispatchEvent(new Event("input", { bubbles: true })); })()`);
await evalJs(`window.__piGuiTest.send()`);
await sleep(800);
console.log("chips after re-send (expect 수정 + 큐3번):", await chips());
console.log("bubbles (expect still only first):", await bubbles());

// wait for dispatch: 큐2번 수정 bubble should appear when its turn comes
for (let i = 0; i < 60; i++) {
  const b = await bubbles();
  if (b.some((t) => t.includes("큐2번 수정"))) break;
  await sleep(500);
}
console.log("bubbles after dispatch:", await bubbles());
await shot("C:/Workspace/pi/pi-gui/screenshots/v3-dispatched.png");
await waitIdle();
await sleep(1000);
console.log("final bubbles:", await bubbles());
console.log("final chips:", await chips());
await shot("C:/Workspace/pi/pi-gui/screenshots/v3-final.png");
ws.close();
process.exit(0);