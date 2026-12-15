// M6 evidence: per-session skill toggling changes the system prompt.
import { mkdtemp, writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PiService } from "../dist-electron/services/pi-service.js";
import { SkillService } from "../dist-electron/services/skill-service.js";

const skillService = new SkillService();

// 1. Install a test skill into the global store via the local installer.
const src = await mkdtemp(path.join(os.tmpdir(), "pi-studio-m6-src-"));
await writeFile(
  path.join(src, "SKILL.md"),
  "---\nname: pi-studio-m6-test\ndescription: M6 evidence skill — only visible when enabled for the session.\n---\n\n# M6 test\n\nDo nothing.\n",
);
const installed = await skillService.installLocal(src);
console.log("[m6] installed skill:", installed.name);

const pi = new PiService(skillService);
const dirA = await mkdtemp(path.join(os.tmpdir(), "pi-studio-m6-a-"));
const dirB = await mkdtemp(path.join(os.tmpdir(), "pi-studio-m6-b-"));

const a = await pi.createSession(dirA);
const b = await pi.createSession(dirB);
const sidA = a.meta.sessionId;
const sidB = b.meta.sessionId;
console.log("[m6] sessions A/B:", sidA.slice(0, 8), sidB.slice(0, 8));

// A: only the test skill enabled. B: nothing enabled.
await skillService.setProfile(sidA, ["pi-studio-m6-test"]);
await pi.reloadSkillProfile(sidA);
await skillService.setProfile(sidB, []);
await pi.reloadSkillProfile(sidB);

const promptA = pi.getSession(sidA).systemPrompt;
const promptB = pi.getSession(sidB).systemPrompt;
const inA = promptA.includes("pi-studio-m6-test");
const inB = promptB.includes("pi-studio-m6-test");
console.log(`[m6] systemPrompt contains skill: A=${inA} B=${inB}`);
console.log(`[m6] prompt lengths: A=${promptA.length} B=${promptB.length}`);

const ok = inA && !inB;
console.log(`[m6] RESULT: ${ok ? "PASS" : "FAIL"}`);
process.exit(ok ? 0 : 1);
