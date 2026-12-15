// Verify slash command auto-detection from installed packages (extensions/skills/prompts).
import { PiService } from "../dist-electron/services/pi-service.js";
import { SkillService } from "../dist-electron/services/skill-service.js";

const pi = new PiService(new SkillService());
const created = await pi.createSession(process.cwd(), process.env.PI_GUI_MODEL);
const sid = created.meta.sessionId;
console.log("[pkg-test] session:", sid.slice(0, 8));
const cmds = await pi.slashCommands(sid);
const bySource = {};
for (const c of cmds) (bySource[c.source] ??= []).push(c.name);
console.log("[pkg-test] totals:", JSON.stringify(Object.fromEntries(Object.entries(bySource).map(([k, v]) => [k, v.length]))));
for (const c of cmds) console.log(`  [${c.source}] /${c.name}${c.hint ? " " + c.hint : ""} — ${c.description.slice(0, 60)}`);
await pi.disposeSession(sid);
process.exit(cmds.length > 0 ? 0 : 1);
