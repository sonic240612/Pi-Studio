// Verify queue panel: stacked rows, run-now/edit/remove buttons, send+stop together.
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
const rows = () => evalJs(`[...document.querySelectorAll(".queue-row")].map(r => r.querySelector(".queue-text").textContent)`);
const inputVal = () => evalJs(`document.querySelector("textarea")?.value ?? ""`);
const setInput = (text) =>
  evalJs(`(() => { const ta = document.querySelector("textarea"); const s = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set; s.call(ta, ${JSON.stringify(text)}); ta.dispatchEvent(new Event("input", { bubbles: true })); })()`);

await evalJs(`window.__piGuiTest.typeText("bash 도구로 'sleep 14 && echo V4-OK' 실행 후 한 줄 요약")`);
await evalJs(`window.__piGuiTest.send()`);
await sleep(2000);
await setInput("큐원: 색은?");
await evalJs(`window.__piGuiTest.send()`);
await setInput("큐투: 숫자는?");
await evalJs(`window.__piGuiTest.send()`);
await sleep(600);
console.log("queue rows:", await rows());
console.log("composer buttons while busy:", await evalJs(`[...document.querySelectorAll(".composer-card button")].map(b => b.className)`));
await shot("C:/Workspace/pi/pi-gui/screenshots/v4-panel.png");

// edit: pencil on first row -> input, row gone
await evalJs(`[...document.querySelectorAll(".queue-row")][0].querySelectorAll(".queue-actions button")[1].click()`);
await sleep(500);
console.log("input after pencil (expect 큐원: 색은?):", await inputVal());
console.log("rows after pencil (expect 큐투 only):", await rows());
// re-send edited text into queue
await setInput("큐원 수정: 색은 노랑?");
await evalJs(`window.__piGuiTest.send()`);
await sleep(600);
console.log("rows after re-send:", await rows());

// add one more and run-now it (abort current work, run immediately)
await setInput("큐삼: 과일은?");
await evalJs(`window.__piGuiTest.send()`);
await sleep(600);
console.log("rows before run-now:", await rows());
await evalJs(`[...document.querySelectorAll(".queue-row")][2].querySelectorAll(".queue-actions button")[0].click()`);
await sleep(1500);
console.log("rows after run-now (expect 큐원 수정, 큐투):", await rows());
for (let i = 0; i < 40; i++) {
  const b = await bubbles();
  if (b.some((t) => t.includes("큐삼"))) break;
  await sleep(500);
}
console.log("bubbles (큐삼 should be in chat after run-now):", await bubbles());
await shot("C:/Workspace/pi/pi-gui/screenshots/v4-runnow.png");
// wait full settle
for (let i = 0; i < 200; i++) {
  const running = await evalJs(`[...document.querySelectorAll(".topbar span")].some(s => s.textContent.includes("실행 중"))`);
  const rowsNow = await rows();
  if (!running && rowsNow.length === 0) break;
  await sleep(500);
}
console.log("final rows:", await rows());
console.log("final bubbles:", await bubbles());
await shot("C:/Workspace/pi/pi-gui/screenshots/v4-final.png");
ws.close();
process.exit(0);