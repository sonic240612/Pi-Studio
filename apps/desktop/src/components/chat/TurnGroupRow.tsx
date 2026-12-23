import { Fragment, memo, type Dispatch, type JSX, type SetStateAction } from "react";
import type { TurnGroup } from "../../types/chat";
import { fmtWorked } from "../../utils/time";
import { ThinkingBlock } from "./MarkdownParts";
import { MessageView } from "./MessageView";

export interface TurnGroupRowProps {
  group: TurnGroup;
  index: number;
  thinkingOpen: boolean;
  toolsOpen: boolean | null;
  busy: boolean;
  isOpen: boolean;
  setOpenGroups: Dispatch<SetStateAction<Record<string, boolean>>>;
}

export const TurnGroupRow = memo(function TurnGroupRow({
  group,
  index,
  thinkingOpen,
  toolsOpen,
  busy,
  isOpen,
  setOpenGroups,
}: TurnGroupRowProps): JSX.Element {
  const gid = group.head?.id ?? `turn-open-${index}`;
  const thoughts = group.items.filter((msg) => msg.role === "assistant");
  const tools = group.items.filter((msg) => msg.role === "tool");
  const others = group.items.filter((msg) => msg.role !== "assistant" && msg.role !== "tool");
  const inner = [...others, ...thoughts, ...tools];
  if (group.head === null && inner.length === 0) return <></>;

  const hasInner = group.items.some(
    (msg) => msg.role === "tool" || (msg.role === "assistant" && (msg.segments ?? []).some((s) => s.type === "thinking")),
  );

  return (
    <div key={gid} className="turn-group">
      {others.map((msg) => (
        <MessageView key={msg.id} msg={msg} thinkingOpen={thinkingOpen} toolsOpen={toolsOpen} />
      ))}
      {group.head !== null || busy || hasInner ? (
        <div className={`worked-group ${isOpen ? "open" : ""}`}>
          <button
            type="button"
            className="worked-summary"
            aria-expanded={isOpen}
            onClick={() => setOpenGroups((prev) => ({ ...prev, [gid]: !isOpen }))}
          >
            {group.head?.durationMs !== undefined ? `Worked for ${fmtWorked(group.head.durationMs)}` : "작업 중…"}
            <span className="worked-arrow" aria-hidden="true">
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9 6l6 6-6 6" />
              </svg>
            </span>
          </button>
          <div className={`worked-collapse ${isOpen ? "open" : ""}`}>
            <div className="worked-inner">
              {group.items
                .filter((msg) => msg.role === "assistant" || msg.role === "tool")
                .map((msg): JSX.Element =>
                  msg.role === "tool" ? (
                    <MessageView key={msg.id} msg={msg} thinkingOpen={thinkingOpen} toolsOpen={toolsOpen} />
                  ) : (
                    <Fragment key={msg.id}>
                      {(msg.segments ?? [])
                        .filter((segment) => segment.type === "thinking")
                        .map((segment, segmentIndex) => (
                          <ThinkingBlock key={`${msg.id}-${segmentIndex}`} text={segment.text} open={thinkingOpen} />
                        ))}
                    </Fragment>
                  ),
                )}
            </div>
          </div>
        </div>
      ) : null}
      {thoughts.map((msg) => {
        const textSegments = (msg.segments ?? []).filter((segment) => segment.type === "text");
        if (textSegments.length === 0) return null;
        return (
          <MessageView
            key={msg.id}
            msg={{ ...msg, segments: textSegments }}
            thinkingOpen={thinkingOpen}
            toolsOpen={toolsOpen}
          />
        );
      })}
    </div>
  );
});
