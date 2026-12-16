// Drive the running Pi Studio window over CDP: send a tool-heavy prompt, screenshot mid-run.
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
  return res.result?.result?.value;
};
const shot = async (name) => {
  const res = await send("Page.captureScreenshot", { format: "png" });
  const { writeFileSync } = await import("node:fs");
  writeFileSync(name, Buffer.from(res.result.data, "base64"));
  console.log("shot", name);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await evalJs(`window.__piGuiTest.typeText("bash 도구로 'sleep 8 && echo TOOL-DONE' 실행하고 결과 알려줘. thinking에도 충분히 긴 추론 써줘.")`);
await evalJs(`window.__piGuiTest.send()`);
// scroll up mid-stream to test free scroll later; first capture the tool-run stall window
await sleep(6000);
await shot("C:/Workspace/pi/pi-gui/screenshots/probe-toolrun.png");
await sleep(6000);
await shot("C:/Workspace/pi/pi-gui/screenshots/probe-after.png");
// now scroll to top while streaming next run
await evalJs(`window.__piGuiTest.typeText("2부터 30까지 각 수에 대한 thinking 짧게 쓴 뒤 목록 만들어줘")`);
await evalJs(`window.__piGuiTest.send()`);
await sleep(3000);
await evalJs(`document.querySelector(".chat-scroll")?.scrollTo({ top: 0 })`);
await sleep(2500);
const pos = await evalJs(`(() => { const el = document.querySelector(".chat-scroll"); return el ? { top: el.scrollTop, height: el.scrollHeight, client: el.clientHeight } : null; })()`);
console.log("scroll pos after 2.5s of streaming:", JSON.stringify(pos));
await shot("C:/Workspace/pi/pi-gui/screenshots/probe-scroll.png");
ws.close();
process.exit(0);