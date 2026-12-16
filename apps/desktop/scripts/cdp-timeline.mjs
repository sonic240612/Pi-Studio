// Timeline probe: when does each tool pill / running / result appear in the DOM?
const list = await fetch("http://127.0.0.1:9222/json/list").then((r) => r.json());
const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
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
  return res.result?.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await evalJs(`window.__piGuiTest.typeText("write 도구로 C:\\\\Workspace\\\\pi\\\\pi-gui\\\\screenshots\\\\write-probe.txt 파일 만들어줘. 내용은 30줄 한국어 목록. 끝나면 bash로 'sleep 8'.")`);
await evalJs(`window.__piGuiTest.send()`);
const t0 = Date.now();
let last = "";
for (let i = 0; i < 400; i++) {
  const state = await evalJs(`(() => {
    const pills = [...document.querySelectorAll(".tool-pill")].map(p => ({
      name: p.querySelector(".tool-name")?.textContent ?? "?",
      running: !!p.querySelector(".tool-running"),
      result: !!p.querySelector(".tool-section"),
      argsLen: (p.querySelector("pre")?.textContent ?? "").length,
    }));
    return JSON.stringify(pills);
  })()`);
  if (state !== last) {
    console.log(`+${String(Date.now() - t0).padStart(6)}ms ${state}`);
    last = state;
  }
  await sleep(120);
}
ws.close();
process.exit(0);