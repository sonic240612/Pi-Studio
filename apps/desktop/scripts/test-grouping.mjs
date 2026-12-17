// Quick check of the turnGroups + historyToMsgs fixes for the
// "previous answer rendered below the next question" bug.
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");

// --- extract turnGroups logic (post-fix) ---
function groupMessages(messages) {
  const groups = [];
  let cur = { head: null, items: [] };
  for (const msg of messages) {
    if (msg.role === "turn-head") {
      groups.push(cur);
      cur = { head: msg, items: [] };
      continue;
    }
    if (msg.role === "user" && cur.items.length > 0) {
      groups.push(cur);
      cur = { head: null, items: [] };
    }
    cur.items.push(msg);
  }
  groups.push(cur);
  const hasText = (group) =>
    group.items.some((msg) => msg.role === "assistant" && (msg.segments ?? []).some((s) => s.type === "text"));
  const merged = [];
  for (const group of groups) {
    const prev = merged[merged.length - 1];
    if (prev && !hasText(prev)) {
      prev.items = [...prev.items, ...group.items];
      const heads = [prev.head, group.head].filter((h) => h !== null);
      const total = heads.reduce((sum, h) => sum + (h.durationMs ?? 0), 0);
      const lastHead = group.head ?? prev.head;
      prev.head = lastHead ? { ...lastHead, durationMs: total } : null;
    } else {
      merged.push({ head: group.head, items: [...group.items] });
    }
  }
  return merged;
}

// --- render order as the component does: others (user bubbles) -> worked -> answers ---
function renderOrder(groups) {
  const order = [];
  for (const g of groups) {
    const others = g.items.filter((m) => m.role !== "assistant" && m.role !== "tool");
    const thoughts = g.items.filter((m) => m.role === "assistant");
    for (const m of others) order.push(m.text ?? m.id);
    if (g.head !== null || g.items.some((m) => m.role === "tool" || (m.segments ?? []).some((s) => s.type === "thinking"))) {
      order.push(`[worked:${g.head?.id ?? "open"}]`);
    }
    for (const m of thoughts) order.push(m.id);
  }
  return order;
}

const u = (text) => ({ id: `u-${text}`, role: "user", text });
const a = (id, text) => ({ id, role: "assistant", segments: [{ type: "text", text }] });
const head = (id) => ({ id, role: "turn-head", durationMs: 1000 });

// Live: simple Q1/A1, then queued follow-up Q2 while A1 streams -> delivered after A1.
const live = [u("Q1"), head("h1"), a("A1", "ans1"), u("Q2"), head("h2"), a("A2", "ans2")];
console.log("live simple+followup:", renderOrder(groupMessages(live)).join(" "));
// Expected: Q1 [worked:h1] A1 Q2 [worked:h2] A2

// Live: tool-loop turn (second assistant entry joins the same head, no new user msg).
const toolLoop = [u("Q1"), head("h1"), a("A1", ""), { id: "t1", role: "tool" }, head("h2"), a("A2", "ans")];
console.log("live tool loop:     ", renderOrder(groupMessages(toolLoop)).join(" "));
// Expected: Q1 [worked:h1] A1(t1 in worked) [worked:h2] A2

// Live: steering mid-turn (Q2 delivered between tool results and A2).
const steer = [u("Q1"), head("h1"), a("A1", "part1"), u("Q2"), head("h2"), a("A2", "ans2")];
console.log("live steering:      ", renderOrder(groupMessages(steer)).join(" "));
// Expected: Q1 [worked:h1] A1 Q2 [worked:h2] A2

// History file order for follow-ups: u1, u2, a1, a2 (answer persisted after queued msg).
// historyToMsgs (fixed) rebuilds it to: u1, h1, a1, u2, h2, a2.
const histRebuilt = [u("u1"), head("h1"), a("a1", "ans1"), u("u2"), head("h2"), a("a2", "ans2")];
console.log("history rebuilt:    ", renderOrder(groupMessages(histRebuilt)).join(" "));
// Expected: u1 [worked:h1] a1 u2 [worked:h2] a2

// History tool loop: u1, h1, a1(toolcall), a2 -> a2 joins head (no user between).
const histTool = [u("u1"), head("h1"), a("a1", ""), { id: "t1", role: "tool" }, a("a2", "ans")];
console.log("history tool loop:  ", renderOrder(groupMessages(histTool)).join(" "));
// Expected: u1 [worked:h1] a1 a2  (user bubble must NOT be dragged to the end)

// --- run the REAL historyToMsgs from App.tsx on file-ordered messages ---
const { transformSync } = await import("esbuild");
const fnMatch = src.match(/function historyToMsgs[\s\S]*?\n}\n/);
if (!fnMatch) throw new Error("historyToMsgs not found");
let nextN = 0;
const nextId = (p) => `${p}-${++nextN}`;
const blockText = (content) => {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.filter((b) => typeof b === "object" && b !== null && b.type === "text").map((b) => b.text ?? "").join("");
};
const fnJs = transformSync(fnMatch[0], { loader: "ts" }).code;
// eslint-disable-next-line no-eval
const historyToMsgs = eval(`(${fnJs})`);

const userEntry = (text, timestamp) => ({ role: "user", content: [{ type: "text", text }], timestamp });
const assistantEntry = (text, timestamp, toolCall) => ({
  role: "assistant",
  content: toolCall
    ? [{ type: "toolCall", id: "tc1", name: "bash", arguments: {} }]
    : [{ type: "text", text }],
  timestamp,
});

// Follow-up case: file order is u1, u2, a1, a2 (queued msg persisted before answer).
const rebuilt = historyToMsgs([
  userEntry("u1", 100), userEntry("u2", 150), assistantEntry("ans1", 300), assistantEntry("ans2", 400),
]);
console.log("historyToMsgs followup:", rebuilt.map((m) => m.role === "turn-head" ? "HEAD" : m.role === "user" ? m.text : m.segments?.[0]?.text).join(" | "));
console.log("  rendered:", renderOrder(groupMessages(rebuilt)).join(" "));
// Expected: u1 | HEAD | ans1 | u2 | HEAD | ans2  ->  u1 [worked] ans1 u2 [worked] ans2

// Tool-loop case: u1, a1(toolCall), a2 — user bubble must stay at the front.
const rebuiltTool = historyToMsgs([
  userEntry("u1", 100), assistantEntry("", 200, true), assistantEntry("ans", 300),
]);
console.log("historyToMsgs toolloop:", rebuiltTool.map((m) => m.role === "turn-head" ? "HEAD" : m.role === "user" ? m.text : m.role === "tool" ? "pill" : m.segments?.[0]?.text).join(" | "));
console.log("  rendered:", renderOrder(groupMessages(rebuiltTool)).join(" "));
// Expected: u1 | HEAD | (empty a1) | pill | ans -> user bubble first, not dragged to end

// Sanity: the extracted source really contains the fix.
if (!src.includes("groups.push(cur);\n        cur = { head: msg, items: [] };")) throw new Error("turnGroups fix missing in App.tsx");
if (!src.includes("if (firstUserAfterHead !== -1 || !headOpen)")) throw new Error("historyToMsgs fix missing in App.tsx");
console.log("source checks OK");
