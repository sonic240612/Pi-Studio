// Probe raw SDK event order around thinking + tool use.
import {
  createAgentSession,
  DefaultResourceLoader,
  getAgentDir,
  ModelRuntime,
} from "@earendil-works/pi-coding-agent";

const loader = new DefaultResourceLoader({ cwd: process.cwd(), agentDir: getAgentDir() });
await loader.reload();
const spec = process.env.PI_GUI_MODEL;
const [providerId, ...rest] = spec.split("/");
const runtime = await ModelRuntime.create();
const model = runtime.getModel(providerId, rest.join("/"));
if (!model) {
  console.error("model not found");
  process.exit(2);
}
const { session } = await createAgentSession({ resourceLoader: loader, model });
session.setThinkingLevel("high");
const t0 = Date.now();
session.subscribe((event) => {
  const extra =
    event.type === "message_update"
      ? event.assistantMessageEvent?.type
      : event.type === "queue_update"
        ? JSON.stringify({ s: event.steering, f: event.followUp })
        : event.type === "tool_execution_start" || event.type === "tool_execution_end"
          ? event.toolName
          : "";
  console.log(`+${String(Date.now() - t0).padStart(6)}ms ${event.type} ${extra ?? ""}`);
});
await session.prompt("read 도구로 package.json 읽고 한 문장 요약. 그 다음 목록 도구에 대한 설명도 thinking에 충분히 오래 써줘.");
await new Promise((r) => setTimeout(r, 2000));
process.exit(0);