import { extractMessageText, type AgentMessage } from "@pi-studio/shared";
import type { Msg, Segment } from "../types/chat";
import { nextId } from "./id";

/**
 * Rebuilds the GUI turn-group message list from persisted AgentMessage history.
 */
export function historyToMsgs(messages: AgentMessage[]): Msg[] {
  const result: Msg[] = [];
  const toolById = new Map<string, Msg>();
  let turnStartTs: number | null = null;
  let headOpen = false;

  for (const message of messages) {
    const ts = (message as { timestamp?: number }).timestamp;
    if (message.role === "assistant") {
      if (turnStartTs === null) turnStartTs = ts ?? Date.now();
      let lastHeadIdx = -1;
      for (let i = result.length - 1; i >= 0; i -= 1) {
        if (result[i].role === "turn-head") {
          lastHeadIdx = i;
          break;
        }
      }
      let firstUserAfterHead = -1;
      for (let i = lastHeadIdx + 1; i < result.length; i += 1) {
        if (result[i].role === "user") {
          firstUserAfterHead = i;
          break;
        }
      }
      const movedUsers: Msg[] = [];
      if (firstUserAfterHead !== -1) {
        for (let i = result.length - 1; i > firstUserAfterHead; i -= 1) {
          if (result[i].role === "user") movedUsers.unshift(result.splice(i, 1)[0]);
        }
      }
      if (firstUserAfterHead !== -1 || !headOpen) {
        result.push({
          id: nextId("turn"),
          role: "turn-head",
          durationMs: ts !== undefined && turnStartTs !== null ? ts - turnStartTs : undefined,
        });
        headOpen = true;
      }
      const segments: Segment[] = [];
      const pills: Msg[] = [];
      const content = message.content;
      if (typeof content === "string") {
        if (content) segments.push({ type: "text", text: content });
      } else if (Array.isArray(content)) {
        for (const block of content) {
          if (block.type === "text" && block.text) segments.push({ type: "text", text: block.text });
          else if (block.type === "thinking" && block.thinking) segments.push({ type: "thinking", text: block.thinking });
          else if (block.type === "toolCall") {
            const msg: Msg = {
              id: `tool-${block.id ?? nextId("tc")}`,
              role: "tool",
              toolName: block.name,
              toolArgs: typeof block.arguments === "string" ? block.arguments : JSON.stringify(block.arguments ?? {}, null, 2),
            };
            toolById.set(block.id, msg);
            pills.push(msg);
          }
        }
      }
      if (segments.length > 0) result.push({ id: nextId("assistant"), role: "assistant", segments });
      for (const pill of pills) result.push(pill);
      result.push(...movedUsers);
    } else if (message.role === "user") {
      const text = extractMessageText(message.content);
      if (text) {
        result.push({ id: nextId("user"), role: "user", text });
        turnStartTs = ts ?? Date.now();
        headOpen = false;
      }
    } else if (message.role === "toolResult") {
      const target = toolById.get(message.toolCallId);
      const text = extractMessageText(message.content);
      if (target) {
        target.toolResult = text;
        target.toolError = Boolean(message.isError);
      } else {
        result.push({
          id: nextId("tool"),
          role: "tool",
          toolName: "result",
          toolResult: text,
          toolError: Boolean(message.isError),
        });
      }
    }
  }
  return result;
}
