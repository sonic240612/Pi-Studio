import { createAgentSession, DefaultResourceLoader, getAgentDir, ModelRuntime } from "@earendil-works/pi-coding-agent";
const loader = new DefaultResourceLoader({ cwd: process.cwd(), agentDir: getAgentDir() });
await loader.reload();
const runtime = await ModelRuntime.create();
const spec = process.env.PI_GUI_MODEL ?? "";
const slash = spec.indexOf("/");
const model = slash > 0 ? runtime.getModel(spec.slice(0, slash), spec.slice(slash + 1)) : undefined;
if (!model) {
  console.error("PI_GUI_MODEL=provider/model is required");
  process.exit(1);
}
const { session } = await createAgentSession({ resourceLoader: loader, model, thinkingLevel: "high" });
const t0 = Date.now();
let thinkChars = 0, firstThink = null, firstText = null;
session.subscribe((event) => {
  if (event.type === "message_update") {
    const u = event.assistantMessageEvent;
    if (u?.type === "thinking_delta") { thinkChars += u.delta.length; if (!firstThink) firstThink = Date.now() - t0; }
    if (u?.type === "text_delta" && !firstText) firstText = Date.now() - t0;
  }
  if (event.type === "agent_settled") console.log(`[think-test] settled at ${Date.now()-t0}ms, firstThinking=${firstThink}ms, firstText=${firstText}ms, thinkChars=${thinkChars}`);
});
await session.prompt("3*7=?Thoughtfully reason then answer.");
session.dispose();
process.exit(0);
