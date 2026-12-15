// M7 evidence: add a filesystem MCP server, verify its tools register and the model calls one.
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { McpService } from "../dist-electron/services/mcp-service.js";
import { PiService } from "../dist-electron/services/pi-service.js";
import { SkillService } from "../dist-electron/services/skill-service.js";

const workdir = await mkdtemp(path.join(os.tmpdir(), "pi-studio-m7-"));
await writeFile(path.join(workdir, "m7-marker.txt"), "mcp-evidence-ok\n");

const mcp = new McpService();
const added = await mcp.add("e2e-fs", {
  command: "npx",
  args: ["-y", "@modelcontextprotocol/server-filesystem", workdir],
  exposure: "direct",
  description: "Filesystem access for M6 evidence",
});
console.log("[m7] add:", JSON.stringify(added));

const pi = new PiService(new SkillService());
const session = await pi.createSession(workdir, process.env.PI_GUI_MODEL);
const sid = session.meta.sessionId;
console.log("[m7] session:", sid.slice(0, 8));

// Wait for MCP tools to register (npx download can take a while).
const agent = pi.getSession(sid);
let toolNames = [];
for (let i = 0; i < 120; i++) {
  toolNames = (agent.agent.state.tools ?? []).map((t) => t.name).filter((n) => n.startsWith("mcp__e2e_fs__"));
  if (toolNames.length > 0) break;
  await new Promise((r) => setTimeout(r, 1000));
}
console.log("[m7] mcp tools registered:", toolNames.join(", ") || "(none)");

let calledTool = null;
const settled = new Promise((resolve) => {
  agent.subscribe((event) => {
    if (event.type === "tool_execution_start" && event.toolName.startsWith("mcp__e2e_fs__")) {
      calledTool = event.toolName;
    }
    if (event.type === "agent_settled") resolve(undefined);
  });
});

await agent.prompt(
  "mcp__e2e_fs__list_directory 도구(또는 read_text_file)를 사용해서 작업 디렉토리의 파일 목록을 확인하고, m7-marker.txt 내용을 한 줄로 답해줘.",
);
await Promise.race([settled, new Promise((r) => setTimeout(r, 180000))]);
console.log("[m7] model called tool:", calledTool ?? "(none)");

const ok = toolNames.length > 0 && calledTool !== null;
console.log(`[m7] RESULT: ${ok ? "PASS" : "FAIL"}`);

await mcp.remove("e2e-fs");
await pi.disposeSession(sid);
process.exit(ok ? 0 : 1);
