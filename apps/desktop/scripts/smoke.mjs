// SDK-only roundtrip check without Electron: proves createAgentSession + streaming prompt works.
import {
  createAgentSession,
  DefaultResourceLoader,
  getAgentDir,
  ModelRuntime,
} from "@earendil-works/pi-coding-agent";

const loader = new DefaultResourceLoader({ cwd: process.cwd(), agentDir: getAgentDir() });
await loader.reload();

// Optional model override: PI_GUI_MODEL="provider/id" (e.g. amperite-tailscale/Qwen4-35B-A3B-Heretic-v3)
let model;
const spec = process.env.PI_GUI_MODEL;
if (spec) {
  const [providerId, ...rest] = spec.split("/");
  const modelId = rest.join("/");
  const runtime = await ModelRuntime.create();
  model = runtime.getModel(providerId, modelId);
  if (!model) {
    console.error(`[smoke] model not found: ${spec}`);
    process.exit(2);
  }
}

const { session } = await createAgentSession({ resourceLoader: loader, model });

let settled = false;
let text = "";
const done = new Promise((resolve) => {
  session.subscribe((event) => {
    if (event.type === "message_update" && event.assistantMessageEvent?.type === "text_delta") {
      text += event.assistantMessageEvent.delta;
      process.stdout.write(event.assistantMessageEvent.delta);
    }
    if (event.type === "agent_settled") {
      settled = true;
      resolve(undefined);
    }
  });
});

await session.prompt("Reply with exactly: PI-GUI-SMOKE-OK");
await Promise.race([done, new Promise((r) => setTimeout(r, 120000))]);
console.log(`\n[smoke] model=${session.model?.id} settled=${settled} text=${JSON.stringify(text.trim())}`);
session.dispose();
process.exit(settled && text.includes("PI-GUI-SMOKE-OK") ? 0 : 1);
