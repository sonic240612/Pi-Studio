import {
  createAgentSession,
  DefaultResourceLoader,
  getAgentDir,
  ModelRuntime,
} from "@earendil-works/pi-coding-agent";

const loader = new DefaultResourceLoader({ cwd: process.cwd(), agentDir: getAgentDir() });
await loader.reload();
const runtime = await ModelRuntime.create();
const model = runtime.getModel("basalt-local", "Qwen3.8-FN-Abliterated");
if (!model) { console.log("no model basalt-local/Qwen3.8-FN-Abliterated; trying others"); process.exit(1); }
const { session } = await createAgentSession({ resourceLoader: loader, model });
const t0 = Date.now();
session.subscribe((event) => {
  const extra =
    event.type === "message_update"
      ? event.assistantMessageEvent?.type + (event.assistantMessageEvent?.errorMessage ? ` ${event.assistantMessageEvent.errorMessage}` : "") + (event.assistantMessageEvent?.reason ? ` reason=${event.assistantMessageEvent.reason}` : "")
      : event.type === "agent_end"
        ? `willRetry=${event.willRetry}`
        : "";
  console.log(`+${String(Date.now() - t0).padStart(6)}ms ${event.type} ${extra}`);
});
const p = session.prompt("한 단어로 답해: 테스트");
await Promise.race([p, new Promise((r) => setTimeout(r, 45000))]);
await new Promise((r) => setTimeout(r, 3000));
process.exit(0);
