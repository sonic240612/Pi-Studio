import { memo, type JSX } from "react";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import { CHAT_VIRTUALIZATION, TIME_MS } from "../../constants/ui";
import type { Msg } from "../../types/chat";
import { decodeLive, extractToolPath } from "../../utils/text";
import { IconCopy, IconGear } from "../icons/Icons";
import { EditDiff } from "./EditDiff";
import { CodeBlock, ExternalLink, ThinkingBlock } from "./MarkdownParts";

export interface MessageViewProps {
  msg: Msg;
  thinkingOpen: boolean;
  toolsOpen: boolean | null;
}

export const MessageView = memo(function MessageView({
  msg,
  thinkingOpen,
  toolsOpen,
}: MessageViewProps): JSX.Element {
  if (msg.role === "user") {
    return (
      <div className="row-user">
        <div className="bubble-user">{msg.text}</div>
        <div className="msg-actions">
          <button
            type="button"
            title="메시지 복사"
            onClick={() => void navigator.clipboard.writeText(msg.text ?? "")}
          >
            <IconCopy />
          </button>
        </div>
      </div>
    );
  }
  if (msg.role === "system") {
    return <div className="sys-line">{msg.text}</div>;
  }
  if (msg.role === "tool") {
    const running = msg.toolResult === undefined;
    const toolPath = msg.toolArgs ? extractToolPath(msg.toolArgs) : null;
    const maxChars = CHAT_VIRTUALIZATION.TOOL_RESULT_MAX_CHARS;
    return (
      <details
        className={`tool-pill ${running ? "running" : ""}`}
        open={toolsOpen ?? (msg.toolError || running || msg.toolName === "edit")}
      >
        <summary>
          <span className="tool-icon">{running ? <span className="tool-spinner" aria-hidden /> : <IconGear />}</span>
          <span className="tool-name">{msg.toolName}</span>
          {toolPath ? (
            <span className="tool-path" title={toolPath}>
              {toolPath}
            </span>
          ) : null}
          {running ? <span className="tool-running">실행 중…</span> : null}
          {msg.durationMs !== undefined ? (
            <span className="tool-time">{(msg.durationMs / TIME_MS.SECOND).toFixed(1)}s</span>
          ) : null}
          {msg.toolError ? <span className="tool-err">오류</span> : null}
        </summary>
        {msg.toolArgs ? (
          <div className="tool-section">
            <div className="tool-label">인자</div>
            {msg.toolName === "edit" && !running ? (
              <EditDiff args={msg.toolArgs} />
            ) : (
              <pre>{running ? decodeLive(msg.toolArgs) : msg.toolArgs}</pre>
            )}
          </div>
        ) : null}
        {msg.toolResult !== undefined ? (
          <div className="tool-section">
            <div className="tool-label">결과</div>
            <pre className={msg.toolError ? "error" : ""}>
              {msg.toolResult.length > maxChars ? `${msg.toolResult.slice(0, maxChars)}…` : msg.toolResult}
            </pre>
          </div>
        ) : null}
      </details>
    );
  }
  return (
    <div className="row-assistant">
      {(msg.segments ?? []).map((segment, index) =>
        segment.type === "thinking" ? (
          <ThinkingBlock key={index} text={segment.text} open={thinkingOpen} />
        ) : (
          <div key={index} className="markdown">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeHighlight]}
              components={{ code: CodeBlock, a: ExternalLink }}
            >
              {segment.text}
            </ReactMarkdown>
          </div>
        ),
      )}
    </div>
  );
});
