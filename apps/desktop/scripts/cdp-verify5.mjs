// Verify: tool pill appears at toolcall_start (streaming args), and per-turn "Worked for" labels.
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
  if (res.result?.exceptionDetails) console.log("JS ERROR:", JSON.stringify(res.result.exceptionDetails).slice(0, 200));
  return res.result?.result?.value;
};
const shot = async (name) => {
  const res = await send("Page.captureScreenshot", { format: "png" });
  const { writeFileSync } = await import("node:fs");
  writeFileSync(name, Buffer.from(res.result.data, "base64"));
  console.log("shot", name);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await evalJs(`window.__piGuiTest.typeText("write 도구로 C:\\\\Workspace\\\\pi\\\\pi-gui\\\\screenshots\\\\write-probe.txt 파일 만들어줘. 내용은 한국어로 된 30줄 목록. 끝나면 bash로 'sleep 3' 실행.")`);
await evalJs(`window.__piGuiTest.send()`);

const t0 = Date.now();
let pillAt = null;
let runningAt = null;
let resultAt = null;
for (let i = 0; i < 300; i++) {
  const state = await evalJs(`(() => {
    const pills = [...document.querySelectorAll(".tool-pill")];
    const write = pills.find(p => p.textContent.includes("write"));
    return {
      pill: !!write,
      running: !!document.querySelector(".tool-running"),
      result: pills.some(p => p.querySelector(".tool-section")),
    };
  })()`);
  const now = Date.now() - t0;
  if (state.pill && pillAt === null) pillAt = now;
  if (state.running && runningAt === null) runningAt = now;
  if (state.result && resultAt === null && runningAt !== null && now - runningAt > 500) resultAt = now;
  if (pillAt !== null && resultAt !== null) break;
  await sleep(150);
}
console.log(`pill first shown at ${pillAt}ms, running at ${runningAt}ms, result section at ${resultAt}ms`);
console.log("pill shown before result (start-time display):", pillAt !== null && resultAt !== null && pillAt < resultAt);
await shot("C:/Workspace/pi/pi-gui/screenshots/v6-toolpill.png");
for (let i = 0; i < 240; i++) {
  const running = await evalJs(`[...document.querySelectorAll(".topbar span")].some(s => s.textContent.includes("실행 중"))`);
  if (!running) break;
  await sleep(500);
}
await sleep(800);
console.log("worked labels:", await evalJs(`[...document.querySelectorAll(".worked-line")].map(e => e.textContent)`));
await shot("C:/Workspace/pi/pi-gui/screenshots/v6-worked.png");
ws.close();
process.exit(0);