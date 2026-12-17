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
const { session } = await createAgentSession({ resourceLoader: loader, model });
session.subscribe((event) => {
  if (["agent_end", "auto_retry_start", "agent_settled", "message_start"].includes(event.type)) {
    console.log(event.type, JSON.stringify(event).slice(0, 500));
  }
});
session.prompt("한 단어로 답해: 테스트").catch((e) => console.log("prompt rejected:", String(e).slice(0, 200)));
await new Promise((r) => setTimeout(r, 12000));
process.exit(0);
