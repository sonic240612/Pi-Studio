// Verify extension UI (ask_user_question) renders in-GUI, not native dialogs.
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

await evalJs(`window.__piGuiTest.typeText("ask_user_question 도구로 내게 질문 2개 해줘: 첫 질문은 선택지 3개(사과/바나나/포도), 두 번째는 자유 텍스트.")`);
await evalJs(`window.__piGuiTest.send()`);

// wait for any in-GUI ext dialog (custom overlay or select/confirm/input modal)
let kind = null;
for (let i = 0; i < 120; i++) {
  kind = await evalJs(
    `document.querySelector(".ext-ui-modal") ? "ext-ui" : document.querySelector(".ext-custom-backdrop") ? "ext-custom" : null`,
  );
  if (kind) break;
  await sleep(700);
}
console.log("dialog kind:", kind);
await shot("C:/Workspace/pi/pi-gui/screenshots/v5-extdialog.png");

if (kind === "ext-ui") {
  // select: click first option
  let hasOptions = await evalJs(`!!document.querySelector(".ext-ui-options button")`);
  if (hasOptions) {
    console.log("select options:", await evalJs(`[...document.querySelectorAll(".ext-ui-options button")].map(b => b.textContent)`));
    await evalJs(`document.querySelector(".ext-ui-options button").click()`);
    await sleep(800);
  }
  // possibly input next
  for (let i = 0; i < 60; i++) {
    const isOpen = await evalJs(`!!document.querySelector(".ext-ui-input") || !!document.querySelector(".ext-ui-options button")`);
    if (!isOpen) break;
    if (await evalJs(`!!document.querySelector(".ext-ui-options button")`)) {
      await evalJs(`[...document.querySelectorAll(".ext-ui-options button")][1]?.click()`);
    } else {
      await evalJs(`(() => { const ta = document.querySelector(".ext-ui-input"); const s = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set; s.call(ta, "테스트 응답"); ta.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      await evalJs(`(() => { const ta = document.querySelector(".ext-ui-input"); ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); })()`);
    }
    await sleep(800);
  }
}
// wait settle
for (let i = 0; i < 180; i++) {
  const running = await evalJs(`[...document.querySelectorAll(".topbar span")].some(s => s.textContent.includes("실행 중"))`);
  if (!running) break;
  await sleep(500);
}
await shot("C:/Workspace/pi/pi-gui/screenshots/v5-extdone.png");
console.log("last assistant text head:", await evalJs(`[...document.querySelectorAll(".markdown")].pop()?.textContent?.slice(0, 120) ?? ""`));
ws.close();
process.exit(0);