import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Terminal as XTerm } from "xterm";
import { FitAddon } from "@xterm/addon-fit";
import "xterm/css/xterm.css";
import type { JSX, ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import type {
  AgentMessage,
  ExtUiRequest,
  McpServerRow,
  ProviderAuthRow,
  ModelOption,
  PiEventEnvelope,
  ProjectPrefs,
  SavedSessionInfo,
  SessionMeta,
  SessionStatsInfo,
  SlashCommandEntry,
  SkillRow,
  ThinkingLevelOption,
  UpdateStatus,
} from "@pi-studio/shared";

interface Segment {
  type: "text" | "thinking";
  text: string;
}

interface Msg {
  id: string;
  role: "user" | "assistant" | "tool" | "system" | "turn-head";
  text?: string;
  segments?: Segment[];
  toolName?: string;
  toolArgs?: string;
  toolResult?: string;
  toolError?: boolean;
  durationMs?: number;
  /** When the tool pill first appeared (toolcall_start), used for GUI-measured duration. */
  toolStartMs?: number;
}

let counter = 0;
const nextId = (prefix: string): string => `${prefix}-${++counter}`;

const iconStroke = {
  width: 15,
  height: 15,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const IconPencil = (): JSX.Element => (
  <svg {...iconStroke} aria-hidden="true">
    <path d="M4 20l1-4L16.5 4.5l3 3L8 19l-4 1z" />
  </svg>
);

const IconClose = (): JSX.Element => (
  <svg {...iconStroke} aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

/** Folder outline in currentColor (same as the title text); `open` adds the
 *  front-panel divider so collapsed/expanded read without emoji glyphs. */
const IconFolder = ({ open }: { open: boolean }): JSX.Element => (
  <svg {...iconStroke} aria-hidden="true">
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    {open ? <path d="M3 10h18" /> : null}
  </svg>
);

/** Pushpin indicator for a project pinned to the top (replaces the 📌 emoji). */
const IconPin = (): JSX.Element => (
  <svg {...iconStroke} aria-hidden="true">
    <path d="M12 21s-6-5.5-6-10a6 6 0 1 1 12 0c0 4.5-6 10-6 10z" />
    <circle cx="12" cy="11" r="2.2" />
  </svg>
);

const IconCopy = (): JSX.Element => (
  <svg {...iconStroke} aria-hidden="true">
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

/** Right-panel toggle icon: outlined divider when closed, filled pane when open. */
const IconTermPanel = ({ open }: { open: boolean }): JSX.Element => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" stroke="currentColor" strokeWidth="1.5" />
    {open ? (
      <path d="M10.25 3.5h2a1.75 1.75 0 0 1 1.75 1.75v5.5a1.75 1.75 0 0 1-1.75 1.75h-2z" fill="currentColor" />
    ) : (
      <path d="M10.25 2.75v10.5" stroke="currentColor" strokeWidth="1.5" />
    )}
  </svg>
);

const IconSun = (): JSX.Element => (
  <svg {...iconStroke} aria-hidden="true">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
  </svg>
);

const IconMoon = (): JSX.Element => (
  <svg {...iconStroke} aria-hidden="true">
    <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z" />
  </svg>
);

const IconArrowRight = (): JSX.Element => (
  <svg {...iconStroke} aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

const IconTrash = (): JSX.Element => (
  <svg {...iconStroke} aria-hidden="true">
    <path d="M4 7h16" />
    <path d="M9 7V4h6v3" />
    <path d="M6 7l1 13h10l1-13" />
  </svg>
);

const IconUpdate = (): JSX.Element => (
  <svg {...iconStroke} aria-hidden="true">
    <path d="M12 15V3" />
    <path d="M7 8l5-5 5 5" />
    <path d="M5 21h14" />
  </svg>
);

const IconSkill = (): JSX.Element => (
  <svg {...iconStroke} aria-hidden="true">
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
    <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z" />
  </svg>
);

const IconMcp = (): JSX.Element => (
  <svg {...iconStroke} aria-hidden="true">
    <path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3" />
  </svg>
);


const IconGear = (): JSX.Element => (
  <svg {...iconStroke} aria-hidden="true">
    <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

/** Sort icon: a vertical line with up/down arrowheads beside three rows. */
const IconSort = (): JSX.Element => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M7 4v16" />
    <path d="M4 7l3-3 3 3" />
    <path d="M4 17l3 3 3-3" />
    <path d="M13 7h8" />
    <path d="M13 12h8" />
    <path d="M13 17h8" />
  </svg>
);

const IconChevron = (): JSX.Element => (
  <svg {...iconStroke} aria-hidden="true">
    <path d="M6 9l6 6 6-6" />
  </svg>
);

const IconDown = (): JSX.Element => (
  <svg {...iconStroke} aria-hidden="true">
    <path d="M12 5v14" />
    <path d="M5 12l7 7 7-7" />
  </svg>
);

/** Decode complete JSON escape sequences progressively so streamed tool args
 *  (which arrive as \uXXXX-encoded JSON fragments) show readable text mid-stream. */
function decodeLive(raw: string): string {
  const simple: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", '"': '"', "\\": "\\", "/": "/" };
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== "\\" || i + 1 >= raw.length) {
      out += ch;
      continue;
    }
    const next = raw[i + 1];
    if (next === "u") {
      const hex = raw.slice(i + 2, i + 6);
      if (hex.length === 4 && /^[0-9a-fA-F]{4}$/.test(hex)) {
        out += String.fromCharCode(parseInt(hex, 16));
        i += 5;
      } else {
        // Escape split across deltas: keep raw until the next chunk completes it.
        out += `\\u${hex}`;
        i += 1 + hex.length;
      }
      continue;
    }
    if (simple[next]) {
      out += simple[next];
      i += 1;
      continue;
    }
    out += `\\${next}`;
    i += 1;
  }
  return out;
}

/** Human duration for the per-turn "Worked for …" label. */
function fmtWorked(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return rest ? `${m}m ${rest}s` : `${m}m`;
}

function relTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const days = Math.floor(diff / 86400000);
  if (days >= 1) return `${days}d`;
  const hours = Math.floor(diff / 3600000);
  if (hours >= 1) return `${hours}h`;
  const mins = Math.max(1, Math.floor(diff / 60000));
  return `${mins}m`;
}

interface AttachmentChip {
  id: string;
  kind: "image" | "file" | "session";
  name: string;
  data?: string;
  mimeType?: string;
  path?: string;
  url?: string;
  meta?: string;
}

interface TermTabState {
  id: string;
  title: string;
  cwd: string;
  sessionPath?: string;
  /** Raw pi CLI args override (e.g. auth login flows). */
  command?: string[];
}

const SESSION_MIME = "application/x-pi-session";

const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"]);

// Convert a DOM KeyboardEvent into the raw terminal input data strings that
// pi-tui components expect (matchesKey-compatible sequences).
function keyDataFromEvent(event: KeyboardEvent): string {
  switch (event.key) {
    case "ArrowUp":
      return "\x1b[A";
    case "ArrowDown":
      return "\x1b[B";
    case "ArrowRight":
      return "\x1b[C";
    case "ArrowLeft":
      return "\x1b[D";
    case "Enter":
      return "\r";
    case "Escape":
      return "\x1b";
    case "Tab":
      return "\t";
    case "Backspace":
      return "\x7f";
    case "Delete":
      return "\x1b[3~";
    case "PageUp":
      return "\x1b[5~";
    case "PageDown":
      return "\x1b[6~";
    case "Home":
      return "\x1b[H";
    case "End":
      return "\x1b[F";
    case " ":
      return " ";
    default:
      break;
  }
  if (event.ctrlKey && event.key.length === 1) {
    // ctrl+a..z -> \x01..\x1a
    return String.fromCharCode(event.key.toUpperCase().charCodeAt(0) - 64);
  }
  if (event.shiftKey && event.key === "Tab") return "\x1b[Z";
  return event.key;
}

/** Extract plain text from an agent message content (string or content blocks). */
function messageTextOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => (typeof part === "object" && part !== null && (part as { type?: string }).type === "text" ? String((part as { text?: string }).text ?? "") : ""))
    .join("");
}

function isImageFile(name: string, type: string): boolean {
  if (type.startsWith("image/")) return true;
  const lower = name.toLowerCase();
  return [...IMAGE_EXT].some((ext) => lower.endsWith(ext));
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

const THINKING_LEVELS: ThinkingLevelOption[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

interface SlashCommand {
  name: string;
  description: string;
  hint?: string;
}

const SLASH_COMMANDS: SlashCommand[] = [
  { name: "settings", description: "설정 열기" },
  { name: "model", description: "모델 선택/변경", hint: "<provider/model>" },
  { name: "thinking", description: "Thinking 강도 설정", hint: "<level>" },
  { name: "compact", description: "컨텍스트 압축" },
  { name: "name", description: "세션 이름 설정", hint: "<이름>" },
  { name: "export", description: "세션 내보내기 (기본: HTML 대화상자)", hint: "[경로]" },
  { name: "new", description: "새 세션" },
  { name: "fork", description: "세션 포크" },
  { name: "clone", description: "현재 위치에서 세션 복제" },
  { name: "session", description: "세션 정보/통계" },
  { name: "copy", description: "마지막 답변 클립보드 복사" },
  { name: "resume", description: "저장된 세션 목록 펼치기" },
  { name: "reload", description: "스킬/MCP 새로고침" },
  { name: "trust", description: "프로젝트 신뢰 저장" },
  { name: "hotkeys", description: "단축키 보기" },
  { name: "changelog", description: "체인지로그/업데이트" },
];

function blockText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((block): block is { type: string; text?: string } => typeof block === "object" && block !== null)
    .map((block) => (block.type === "text" && typeof block.text === "string" ? block.text : ""))
    .join("");
}

function historyToMsgs(messages: AgentMessage[]): Msg[] {
  const result: Msg[] = [];
  const toolById = new Map<string, Msg>();
  // Rebuild the live turn structure: a user message opens a turn, the first
  // assistant entry of that turn gets the turn-head marker in front of it (same
  // position as live events), following assistant entries join the same group.
  let turnStartTs: number | null = null;
  let headOpen = false;
  for (const message of messages) {
    const ts = (message as { timestamp?: number }).timestamp;
    if (message.role === "assistant") {
      if (turnStartTs === null) turnStartTs = ts ?? Date.now();
      // Queued follow-ups land in the file before the previous answer does
      // (u1, u2, a1...); keep only this turn's user bubble (the first one after
      // the last head) in front of the answer and re-attach later user bubbles
      // after it, so each answer stays under its own question.
      const lastHeadIdx = result.findLastIndex((m) => m.role === "turn-head");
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
      // A question newer than the last head means this answer opens its own turn
      // (mirrors live events, where each dispatched prompt fires its own turn_start);
      // consecutive assistant entries of one tool loop keep sharing the open head.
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
      // Assistant message first, then its tool pills — same order as live events.
      if (segments.length > 0) result.push({ id: nextId("assistant"), role: "assistant", segments });
      for (const pill of pills) result.push(pill);
      result.push(...movedUsers);
    } else if (message.role === "user") {
      const text = blockText(message.content);
      if (text) {
        result.push({ id: nextId("user"), role: "user", text });
        turnStartTs = ts ?? Date.now();
        headOpen = false;
      }
    } else if (message.role === "toolResult") {
      const target = toolById.get(message.toolCallId);
      const text = blockText(message.content);
      if (target) {
        target.toolResult = text;
        target.toolError = Boolean(message.isError);
      } else {
        result.push({ id: nextId("tool"), role: "tool", toolName: "result", toolResult: text, toolError: Boolean(message.isError) });
      }
    }
  }
  return result;
}

/** Markdown link: always hand the URL to the OS browser, never navigate the app. */
function ExternalLink({ href, children }: { href?: string; children?: ReactNode }): JSX.Element {
  return (
    <a
      href={href}
      onClick={(event) => {
        if (!href) return;
        event.preventDefault();
        void window.piGui.openExternal(href);
      }}
    >
      {children}
    </a>
  );
}

function CodeBlock({ children, className }: { children?: ReactNode; className?: string }): JSX.Element {
  const raw = String(children ?? "").replace(/\n$/, "");
  const isBlock = Boolean(className?.includes("language-")) || raw.includes("\n");
  if (!isBlock) return <code className={className}>{children}</code>;
  return (
    <span className="code-block">
      <button
        type="button"
        className="copy-btn"
        onClick={() => void navigator.clipboard.writeText(raw)}
        title="복사"
      >
        복사
      </button>
      <code className={className}>{children}</code>
    </span>
  );
}

/** Embedded pi CLI TUI pane (pty helper process relays over IPC). */
function TermPane({ tab }: { tab: TermTabState }): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const term = new XTerm({ fontSize: 12.5, fontFamily: "Consolas, monospace", scrollback: 4000 });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    fit.fit();
    // The pi TUI footer needs one row of slack, otherwise its last line is clipped.
    const applyRows = (): void => {
      if (term.rows > 2) term.resize(term.cols, term.rows - 1);
      void window.piGui.termResize(tab.id, term.cols, term.rows);
    };
    applyRows();
    const args = tab.command ?? (tab.sessionPath ? ["--session", tab.sessionPath] : []);
    void window.piGui.termOpen(tab.id, tab.cwd, args);
    void window.piGui.termResize(tab.id, term.cols, term.rows);
    const offTerm = window.piGui.onTermEvent((tabId, event, payload) => {
      if (tabId !== tab.id) return;
      if (event === "data") term.write(String(payload));
      if (event === "exit") term.write(`\r\n[pi 종료 (코드 ${String(payload)})]\r\n`);
    });
    const inputDisp = term.onData((data) => void window.piGui.termWrite(tab.id, data));
    const observer = new ResizeObserver(() => {
      fit.fit();
      applyRows();
    });
    observer.observe(host);
    return () => {
      observer.disconnect();
      offTerm();
      inputDisp.dispose();
      term.dispose();
      void window.piGui.termKill(tab.id);
    };
  }, [tab.id]);
  // The padded frame lives on .term-pane; xterm opens in the unpadded .term-host
  // so FitAddon measures the exact content box (padding used to inflate cols/rows
  // and make the terminal spill past the pane edge).
  return (
    <div className="term-pane">
      <div className="term-host" ref={hostRef} />
    </div>
  );
}

const ThinkingBlock = ({ text, open }: { text: string; open: boolean }): JSX.Element => (
  <details className="thinking-line" open={open}>
    <summary>Thinking...</summary>
    <pre>{text}</pre>
  </details>
);

/** Extract the "path" argument from tool args (raw JSON, possibly still streaming). */
function extractToolPath(args: string): string | null {
  try {
    const parsed = JSON.parse(args) as { path?: unknown };
    if (typeof parsed.path === "string") return parsed.path;
  } catch {
    /* incomplete while streaming */
  }
  const match = /"path"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(args);
  if (!match) return null;
  try {
    return JSON.parse(`"${match[1]}"`) as string;
  } catch {
    return match[1];
  }
}

interface DiffRow {
  type: "del" | "add" | "ctx";
  text: string;
}

/** LCS diff rows for one edit replacement (oldText lines vs newText lines). */
function editDiffRows(oldText: string, newText: string): DiffRow[] {
  const a = oldText.split("\n");
  const b = newText.split("\n");
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push({ type: "ctx", text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push({ type: "del", text: a[i] });
      i += 1;
    } else {
      rows.push({ type: "add", text: b[j] });
      j += 1;
    }
  }
  while (i < n) rows.push({ type: "del", text: a[i++] });
  while (j < m) rows.push({ type: "add", text: b[j++] });
  return rows;
}

/** Unified-diff view for edit tool calls: which file, and -/+ changed lines. */
function EditDiff({ args }: { args: string }): JSX.Element {
  const parsed = useMemo(() => {
    try {
      return JSON.parse(args) as { path?: string; edits?: Array<{ oldText?: string; newText?: string }> };
    } catch {
      return null;
    }
  }, [args]);
  const path = parsed?.path;
  const edits = parsed?.edits;
  const [fileLines, setFileLines] = useState<string[] | null>(null);
  useEffect(() => {
    let alive = true;
    if (!path) {
      setFileLines(null);
      return;
    }
    void window.piGui
      .readFileAsBase64(path)
      .then((result) => {
        if (!alive) return;
        const text = new TextDecoder().decode(Uint8Array.from(atob(result.data), (c) => c.charCodeAt(0)));
        setFileLines(text.split("\n"));
      })
      .catch(() => {
        if (alive) setFileLines(null);
      });
    return () => {
      alive = false;
    };
  }, [path]);
  if (!parsed || !edits?.length) return <pre>{args}</pre>;
  return (
    <div className="tool-diff">
      {edits.map((edit, editIndex) => {
        const rows = editDiffRows(edit.oldText ?? "", edit.newText ?? "");
        // Anchor line numbers at the edit site in the current file when possible.
        let fileNo: number | null = null;
        let delNo: number | null = null;
        if (fileLines && edit.newText) {
          const first = edit.newText.split("\n")[0];
          const idx = fileLines.indexOf(first);
          if (idx >= 0) {
            fileNo = idx + 1;
            delNo = idx + 1;
          }
        }
        return (
          <div key={editIndex} className="diff-hunk">
            <div className="diff-dots">…</div>
            {rows.map((row, rowIndex) => {
              let shownNo: number | undefined;
              let prefix = " ";
              if (row.type === "ctx") {
                shownNo = fileNo ?? undefined;
                fileNo = (fileNo ?? 0) + 1;
              } else if (row.type === "del") {
                shownNo = delNo ?? undefined;
                delNo = (delNo ?? 0) + 1;
                prefix = "-";
              } else {
                shownNo = fileNo ?? undefined;
                fileNo = (fileNo ?? 0) + 1;
                prefix = "+";
              }
              return (
                <div key={rowIndex} className={`diff-row diff-${row.type}`}>
                  <span className="diff-no">{shownNo ?? ""}</span>
                  <span>
                    {prefix}
                    {row.text}
                  </span>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

// Virtualized chat: only groups near the viewport render, so typing stays
// fast no matter how long the session grows. Scrolling up mounts older
// groups just before they appear (overscan); scrolling down unmounts them
// again. A hysteresis band keeps the mounted range from thrashing when
// scrolling back and forth, while still unloading groups far outside the
// viewport. Heights are cached per group key, so a remounted group keeps
// its real height and the total scroll height stays stable (no jump).
const CHAT_OVERSCAN = 600;
const CHAT_HYSTERESIS_GROUPS = 6;
const groupKey = (group: { head: Msg | null }, index: number): string => group.head?.id ?? `turn-open-${index}`;

function ChatGroupList({
  groups,
  scrollRef,
  thinkingOpen,
  toolsOpen,
  busy,
  openGroups,
  setOpenGroups,
}: {
  groups: Array<{ head: Msg | null; items: Msg[] }>;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  thinkingOpen: boolean;
  toolsOpen: boolean | null;
  busy: boolean;
  openGroups: Record<string, boolean>;
  setOpenGroups: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
}): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const [windowState, setWindowState] = useState({ top: 0, bottom: 0, scrollTop: 0, clientHeight: 0 });
  // rAF-throttled: a fast scroll fires dozens of scroll events per frame.
  const rafRef = useRef(0);
  const measure = useCallback((): void => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      const el = scrollRef.current;
      if (!el) return;
      setWindowState({ top: el.scrollTop, bottom: el.scrollTop + el.clientHeight, scrollTop: el.scrollTop, clientHeight: el.clientHeight });
    });
  }, [scrollRef]);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => {
      el.removeEventListener("scroll", measure);
      observer.disconnect();
      cancelAnimationFrame(rafRef.current);
    };
  }, [measure, scrollRef]);
  // Measured row heights live in state (not a ref) so offsets recompute
  // once real heights are known instead of staying on the 120px fallback.
  // Keyed by stable group key (data-key), not child position: only the
  // visible window is mounted, so child order does not match group order,
  // and a group that was measured once keeps its height when remounted.
  const heightsRef = useRef<Record<string, number>>({});
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [mounted, setMounted] = useState({ start: 0, end: 0 });
  // Observe each mounted row's real height instead of sampling it on
  // renders: streaming text grows continuously and the worked-group
  // collapse animates over 0.22s, so a render-time snapshot went stale
  // mid-animation and the next row sat on a wrong offset (gap when the
  // cache was too tall, overlap when too short). The observer keeps the
  // cache in sync with the painted height at all times; updates are
  // batched through rAF so a growing row does not re-render per token.
  // One persistent observer, attached to children after every render.
  // (Attaching in useEffect([mounted]) captured the DOM of the previous
  // render: rows mounted by the setMounted re-render were never observed,
  // kept the 120px fallback height, and the next row overlapped them.)
  const rowObserverRef = useRef<ResizeObserver | null>(null);
  const observedRowsRef = useRef(new Set<HTMLElement>());
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (!rowObserverRef.current) {
      let raf = 0;
      rowObserverRef.current = new ResizeObserver((entries) => {
        if (raf) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          let changed = false;
          for (const entry of entries) {
            const key = (entry.target as HTMLElement).dataset.key;
            if (!key) continue;
            const h = (entry.target as HTMLElement).offsetHeight;
            // A row reports 0 while unmounting; caching that collapses
            // the group and overlaps the next row until it remounts.
            if (!h) continue;
            if (heightsRef.current[key] !== h) {
              heightsRef.current[key] = h;
              changed = true;
            }
          }
          if (changed) setHeights({ ...heightsRef.current });
        });
      });
    }
    // Drop rows that unmounted so their stale 0-height reports stop
    // reaching the cache and a remount re-observes the node.
    const current = new Set([...container.children] as HTMLElement[]);
    for (const node of observedRowsRef.current) {
      if (!current.has(node)) {
        rowObserverRef.current?.unobserve(node);
        observedRowsRef.current.delete(node);
      }
    }
    current.forEach((node) => {
      if (!observedRowsRef.current.has(node)) {
        observedRowsRef.current.add(node);
        rowObserverRef.current?.observe(node);
      }
    });
  });
  useEffect(() => () => {
    rowObserverRef.current?.disconnect();
    rowObserverRef.current = null;
    observedRowsRef.current.clear();
  }, []);
  // Safety net: synchronously re-measure after any render that changed
  // the groups, the mounted range, or busy. The observer above catches
  // mid-animation sizes, but the busy -> idle flip closes every
  // <details> at once; if the observer's rAF batch was pending when the
  // mounted range shifted, the cache could keep the pre-collapse height
  // and the next row would sit on top of this one.
  useLayoutEffect(() => {
    const nodes = containerRef.current?.children ?? [];
    let changed = false;
    [...nodes].forEach((node) => {
      const key = (node as HTMLElement).dataset.key;
      if (!key) return;
      const h = (node as HTMLElement).offsetHeight;
      if (!h) return;
      if (heightsRef.current[key] !== h) {
        heightsRef.current[key] = h;
        changed = true;
      }
    });
    if (changed) setHeights({ ...heightsRef.current });
  }, [groups, mounted, busy]);
  // Two-pass: first compute every group's offset from cached heights,
  // then pick the target window. (A single pass with a 120px fallback
  // underestimates totalHeight, so `bottom` could exceed it and the
  // "acc - overscan < bottom" test would match every group at once.)
  const offsets = useMemo(() => {
    const arr: Array<{ offset: number; height: number }> = [];
    let acc = 0;
    for (let i = 0; i < groups.length; i++) {
      const h = heights[groupKey(groups[i], i)] ?? 120;
      arr.push({ offset: acc, height: h });
      acc += h;
    }
    return { arr, totalHeight: acc };
  }, [groups, heights]);
  // Mounted range with hysteresis: expand immediately to the target
  // window, but only shrink an edge once the target has moved
  // CHAT_HYSTERESIS_GROUPS past it, so back-and-forth scrolling does
  // not constantly mount/unmount the same rows.
  useEffect(() => {
    if (offsets.arr.length === 0) return;
    let start = offsets.arr.length;
    let end = -1;
    for (let i = 0; i < offsets.arr.length; i++) {
      const { offset, height } = offsets.arr[i];
      if (offset + height > windowState.top - CHAT_OVERSCAN && offset < windowState.bottom + CHAT_OVERSCAN) {
        if (i < start) start = i;
        end = i;
      }
    }
    if (end < 0) return;
    setMounted((prev) => {
      const nextStart = start < prev.start ? start : start > prev.start + CHAT_HYSTERESIS_GROUPS ? start : prev.start;
      const nextEnd = end > prev.end ? end : end < prev.end - CHAT_HYSTERESIS_GROUPS ? end : prev.end;
      return nextStart === prev.start && nextEnd === prev.end ? prev : { start: Math.max(0, nextStart), end: Math.min(offsets.arr.length - 1, nextEnd) };
    });
  }, [windowState, offsets]);
  const renderEnd = Math.min(mounted.end, groups.length - 1);
  return (
    // Plain relative box inside the outer .chat-column: nesting a second
    // .chat-column made `margin: 0 auto` shrink it to fit-content (48px).
    <div ref={containerRef} style={{ position: "relative", width: "100%", height: offsets.totalHeight }}>
      {Array.from({ length: Math.max(0, renderEnd - mounted.start + 1) }, (_, k) => mounted.start + k).map((index) => {
        const group = groups[index];
        if (!group) return null;
        return (
          <div key={index} data-key={groupKey(group, index)} style={{ position: "absolute", top: offsets.arr[index]?.offset ?? 0, left: 0, right: 0 }}>
            <TurnGroupRow
              group={group}
              index={index}
              thinkingOpen={thinkingOpen}
              toolsOpen={toolsOpen}
              busy={busy}
              isOpen={openGroups[group.head?.id ?? `turn-open-${index}`] ?? (busy && index === groups.length - 1)}
              setOpenGroups={setOpenGroups}
            />
          </div>
        );
      })}
    </div>
  );
}

const TurnGroupRow = memo(
  function TurnGroupRow({
    group,
    index,
    thinkingOpen,
    toolsOpen,
    busy,
    isOpen,
    setOpenGroups,
  }: {
    group: { head: Msg | null; items: Msg[] };
    index: number;
    thinkingOpen: boolean;
    toolsOpen: boolean | null;
    busy: boolean;
    isOpen: boolean;
    setOpenGroups: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  }): JSX.Element {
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
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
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
          return <MessageView key={msg.id} msg={{ ...msg, segments: textSegments }} thinkingOpen={thinkingOpen} toolsOpen={toolsOpen} />;
        })}
      </div>
    );
  },
);

const MessageView = memo(
  function MessageView({
    msg,
    thinkingOpen,
    toolsOpen,
  }: {
    msg: Msg;
    thinkingOpen: boolean;
    toolsOpen: boolean | null;
  }): JSX.Element {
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
    return (
      <details className={`tool-pill ${running ? "running" : ""}`} open={toolsOpen ?? (msg.toolError || running || msg.toolName === "edit")}>
        <summary>
          <span className="tool-icon">{running ? <span className="tool-spinner" aria-hidden /> : "⚙"}</span>
          <span className="tool-name">{msg.toolName}</span>
          {toolPath ? (
            <span className="tool-path" title={toolPath}>
              {toolPath}
            </span>
          ) : null}
          {running ? <span className="tool-running">실행 중…</span> : null}
          {msg.durationMs !== undefined ? <span className="tool-time">{(msg.durationMs / 1000).toFixed(1)}s</span> : null}
          {msg.toolError ? <span className="tool-err">오류</span> : null}
        </summary>
        {msg.toolArgs ? (
          <div className="tool-section">
            <div className="tool-label">인자</div>
            {msg.toolName === "edit" && !running ? <EditDiff args={msg.toolArgs} /> : <pre>{running ? decodeLive(msg.toolArgs) : msg.toolArgs}</pre>}
          </div>
        ) : null}
        {msg.toolResult !== undefined ? (
          <div className="tool-section">
            <div className="tool-label">결과</div>
            <pre className={msg.toolError ? "error" : ""}>{msg.toolResult.length > 4000 ? `${msg.toolResult.slice(0, 4000)}…` : msg.toolResult}</pre>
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
            <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]} components={{ code: CodeBlock, a: ExternalLink }}>
              {segment.text}
            </ReactMarkdown>
          </div>
        ),
      )}
    </div>
  );
  },
);

interface ModelPickerProps {
  models: ModelOption[];
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}

function ModelPicker({ models, value, disabled, onChange }: ModelPickerProps): JSX.Element {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const current = models.find((model) => `${model.providerId}/${model.modelId}` === value);
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? models.filter((model) => model.name.toLowerCase().includes(needle)).slice(0, 300)
    : models.slice(0, 300);
  // Keep the currently used model pinned at the top of the list.
  const ordered = current ? [current, ...filtered.filter((model) => model !== current)] : filtered;

  return (
    <span className="model-picker">
      <button
        type="button"
        className="pill-btn model-btn"
        disabled={disabled}
        onClick={() => {
          setOpen((v) => !v);
          setQuery("");
        }}
        title="모델 검색/선택"
      >
        {current ? current.modelId : "모델 선택…"}
      </button>
      {open ? (
        <span className="picker-panel">
          <input
            className="picker-search"
            autoFocus
            placeholder="모델 이름 검색…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="picker-list">
            {ordered.map((model) => (
              <button
                key={`${model.providerId}/${model.modelId}`}
                type="button"
                className={`picker-item ${model.name === value ? "selected" : ""}`}
                onClick={() => {
                  onChange(model.name);
                  setOpen(false);
                }}
              >
                <span className="picker-model">{model.modelId}</span>
                <span className="picker-provider">{model.providerId}</span>
              </button>
            ))}
            {ordered.length === 0 ? <span className="picker-empty">결과 없음</span> : null}
          </span>
        </span>
      ) : null}
    </span>
  );
}

interface SearchSelectProps {
  options: string[];
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}

function SearchSelect({ options, value, onChange, placeholder }: SearchSelectProps): JSX.Element {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? options.filter((option) => option.toLowerCase().includes(needle)).slice(0, 200)
    : options.slice(0, 200);
  return (
    <span className="model-picker settings-select">
      <button
        type="button"
        className="pill-btn settings-btn"
        onClick={() => {
          setOpen((v) => !v);
          setQuery("");
        }}
      >
        {value || placeholder}
      </button>
      {open ? (
        <span className="picker-panel">
          <input
            className="picker-search"
            autoFocus
            placeholder="검색…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="picker-list">
            {filtered.map((option) => (
              <button
                key={option}
                type="button"
                className={`picker-item ${option === value ? "selected" : ""}`}
                onClick={() => {
                  onChange(option);
                  setOpen(false);
                }}
              >
                <span className="picker-model">{option}</span>
              </button>
            ))}
            {filtered.length === 0 ? <span className="picker-empty">결과 없음</span> : null}
          </span>
        </span>
      ) : null}
    </span>
  );
}

interface ThinkingPickerProps {
  value: ThinkingLevelOption;
  disabled: boolean;
  onChange: (value: ThinkingLevelOption) => void;
}

function ThinkingPicker({ value, disabled, onChange }: ThinkingPickerProps): JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <span className="model-picker thinking-picker">
      <button
        type="button"
        className="pill-btn thinking-btn"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        title="Thinking 강도"
      >
        {value}
        <span className="thinking-chevron">
          <IconChevron />
        </span>
      </button>
      {open ? (
        <span className="picker-panel thinking-panel">
          <span className="picker-list">
            {THINKING_LEVELS.map((level) => (
              <button
                key={level}
                type="button"
                className={`picker-item ${level === value ? "selected" : ""}`}
                onClick={() => {
                  onChange(level);
                  setOpen(false);
                }}
              >
                <span className="picker-model">{level}</span>
              </button>
            ))}
          </span>
        </span>
      ) : null}
    </span>
  );
}

export default function App() {
  const [sessions, setSessions] = useState<SessionMeta[]>([]);
  const [saved, setSaved] = useState<SavedSessionInfo[]>([]);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  // Optimistic selection set synchronously on row click, so the highlight
  // lands before the (slow) session open completes.
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  // True while a session switch is in flight: show the skeleton instead of
  // the Pi Studio empty state during the blank-chat window.
  const [switching, setSwitching] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [slashIdx, setSlashIdx] = useState(0);
  const [dynamicCommands, setDynamicCommands] = useState<SlashCommandEntry[]>([]);
  const [argMatches, setArgMatches] = useState<Array<{ name: string; description: string }>>([]);
  const [extCustomLines, setExtCustomLines] = useState<string[] | null>(null);
  const extCustomRef = useRef<string[] | null>(null);
  extCustomRef.current = extCustomLines;
  // In-GUI extension dialogs (select/confirm/input/editor) replacing native Windows dialogs.
  const [extUi, setExtUi] = useState<ExtUiRequest | null>(null);
  const [extUiValue, setExtUiValue] = useState("");
  const extUiRef = useRef<ExtUiRequest | null>(null);
  extUiRef.current = extUi;
  const answerExtUi = (value: string | boolean | null): void => {
    const request = extUiRef.current;
    if (!request) return;
    setExtUi(null);
    void window.piGui.extUiAnswer(request.sessionId, request.id, value);
  };
  // The saved list is the only session list now, so it starts expanded.
  const [showSaved, setShowSaved] = useState(true);
  const [savedSort, setSavedSort] = useState<"recent" | "oldest" | "name">(() => {
    const v = localStorage.getItem("pi-studio.savedSort");
    return v === "oldest" || v === "name" ? v : "recent";
  });
  const [savedGrouped, setSavedGrouped] = useState<boolean>(() => localStorage.getItem("pi-studio.savedGrouped") !== "0");
  const [savedMenuOpen, setSavedMenuOpen] = useState(false);
  const changeSavedSort = (value: "recent" | "oldest" | "name"): void => {
    setSavedSort(value);
    localStorage.setItem("pi-studio.savedSort", value);
  };
  const changeSavedGrouped = (value: boolean): void => {
    setSavedGrouped(value);
    localStorage.setItem("pi-studio.savedGrouped", value ? "1" : "0");
  };
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  // Per-project (cwd-keyed) display name / pin, persisted in ~/.pi-studio/config.json.
  const [projectPrefs, setProjectPrefs] = useState<Record<string, ProjectPrefs>>({});
  const [projectMenuCwd, setProjectMenuCwd] = useState<string | null>(null);
  const [renamingCwd, setRenamingCwd] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renamingSessionPath, setRenamingSessionPath] = useState<string | null>(null);
  const [sessionRenameDraft, setSessionRenameDraft] = useState("");
  const updateProjectPref = (cwd: string, patch: Partial<ProjectPrefs>): void => {
    const next: Record<string, ProjectPrefs> = { ...projectPrefs, [cwd]: { ...projectPrefs[cwd], ...patch } };
    setProjectPrefs(next);
    void window.piGui.setConfig({ projectPrefs: next }).catch(() => undefined);
  };
  const removeProjectPref = (cwd: string): void => {
    if (!(cwd in projectPrefs)) return;
    const next = { ...projectPrefs };
    delete next[cwd];
    setProjectPrefs(next);
    void window.piGui.setConfig({ projectPrefs: next }).catch(() => undefined);
  };
  const [hoverInfo, setHoverInfo] = useState<{
    title: string;
    folder: string;
    meta?: string;
    x: number;
    y: number;
  } | null>(null);
  const tooltipTimer = useRef<number | null>(null);
  const scheduleTooltip = (payload: { title: string; folder: string; meta?: string; x: number; y: number }): void => {
    if (tooltipTimer.current !== null) window.clearTimeout(tooltipTimer.current);
    tooltipTimer.current = window.setTimeout(() => setHoverInfo(payload), 700);
  };
  const cancelTooltip = (): void => {
    if (tooltipTimer.current !== null) window.clearTimeout(tooltipTimer.current);
    tooltipTimer.current = null;
    setHoverInfo(null);
  };
  const [stats, setStats] = useState<SessionStatsInfo | null>(null);
  const [compacting, setCompacting] = useState(false);
  const [attachments, setAttachments] = useState<AttachmentChip[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [showUpdates, setShowUpdates] = useState(false);
  const [updateOutput, setUpdateOutput] = useState<string>("");
  const [updating, setUpdating] = useState(false);
  const [selfUpdated, setSelfUpdated] = useState(false);
  const [showSkills, setShowSkills] = useState(false);
  const [skillRows, setSkillRows] = useState<SkillRow[]>([]);
  const [skillProfile, setSkillProfile] = useState<string[] | null>(null);
  const [skillSpec, setSkillSpec] = useState("");
  const [skillError, setSkillError] = useState<string | null>(null);
  const [showMcp, setShowMcp] = useState(false);
  const [mcpRows, setMcpRows] = useState<McpServerRow[]>([]);
  const [mcpOutput, setMcpOutput] = useState("");
  const [mcpForm, setMcpForm] = useState({ name: "", command: "npx", args: "-y @modelcontextprotocol/server-filesystem .", url: "", exposure: "direct" });
  const [mcpError, setMcpError] = useState<string | null>(null);
  const [trust, setTrust] = useState<{ required: boolean; trusted: boolean } | null>(null);
  const [showTerm, setShowTerm] = useState(false);
  const [termWidth, setTermWidth] = useState(480);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  // Grow with content but never shrink below one line and never past the cap,
  // so the wrapped placeholder cannot make the box bounce vertically.
  const autoGrowComposer = (): void => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "34px";
    el.style.height = `${Math.min(120, Math.max(34, el.scrollHeight))}px`;
  };
  // re-measure after renders so clearing the input shrinks the box back
  useEffect(() => {
    autoGrowComposer();
  }, [input]);
  const termDragRef = useRef(false);
  useEffect(() => {
    const move = (e: MouseEvent): void => {
      if (!termDragRef.current) return;
      // clamp: never wider than half the window (640px cap), never narrower than 320px
      setTermWidth(Math.min(640, Math.max(320, window.innerWidth - e.clientX)));
    };
    const up = (): void => {
      termDragRef.current = false;
      document.body.classList.remove("term-resizing");
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
  }, []);
  const [termTabs, setTermTabs] = useState<TermTabState[]>([]);
  const [activeTermId, setActiveTermId] = useState<string | null>(null);
  const [providerRows, setProviderRows] = useState<ProviderAuthRow[]>([]);
  const [apiKeyProvider, setApiKeyProvider] = useState<string | null>(null);
  const [apiKeyValue, setApiKeyValue] = useState("");
  const [theme, setTheme] = useState<string>("light");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  // Follow the stream only while the user stays near the bottom; free scrolling otherwise.
  const stickBottomRef = useRef(true);
  // While the scroll-to-bottom button's smooth scroll is running, ignore
  // intermediate onScroll events so they don't cancel the follow.
  const scrollingToBottomRef = useRef(false);
  const busyRef = useRef(false);
  // Ctrl+T / Ctrl+O user overrides for thinking/tool block expansion (null = default behavior).
  const [thinkingOverride, setThinkingOverride] = useState<boolean | null>(null);
  const [toolsOverride, setToolsOverride] = useState<boolean | null>(null);
  // Manual expand/collapse state for per-turn "Worked for …" groups.
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [queued, setQueued] = useState<{ steering: string[]; followUp: string[] }>({ steering: [], followUp: [] });
  const [queueCollapsed, setQueueCollapsed] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsForm, setSettingsForm] = useState<{
    defaultProvider: string;
    defaultModel: string;
    defaultThinkingLevel: string;
    hideThinkingBlock: boolean;
    enableSkillCommands: boolean;
    steeringMode: string;
    followUpMode: string;
    defaultProjectTrust: string;
  }>({ defaultProvider: "", defaultModel: "", defaultThinkingLevel: "medium", hideThinkingBlock: false, enableSkillCommands: true, steeringMode: "all", followUpMode: "all", defaultProjectTrust: "ask" });
  const [settingsSaved, setSettingsSaved] = useState(false);

  useEffect(() => {
    void window.piGui
      .checkUpdates()
      .then(setUpdateStatus)
      .catch(() => setUpdateStatus(null));
    void window.piGui
      .getConfig()
      .then((config) => {
        const t = typeof config.theme === "string" ? config.theme : "light";
        setTheme(t);
        document.body.dataset.theme = t;
        const prefs = config.projectPrefs;
        if (prefs && typeof prefs === "object" && !Array.isArray(prefs)) {
          setProjectPrefs(prefs as Record<string, ProjectPrefs>);
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const meta = sessions.find((s) => s.sessionId === activeId);
    if (!meta) {
      setTrust(null);
      return;
    }
    void window.piGui.trustCheck(meta.cwd).then(setTrust).catch(() => setTrust(null));
  }, [activeId, sessions]);

  const runUpdate = async (targets: string[]): Promise<void> => {
    setUpdating(true);
    setUpdateOutput((prev) => `${prev}\n$ pi ${targets.join(" ")}\n`);
    const result = await window.piGui.runUpdate(targets);
    setUpdateOutput((prev) => `${prev}${result.output}\n[exit ${result.code}]\n`);
    setUpdating(false);
    if (targets.includes("--all") || targets.length === 0 || targets[0] === "self") setSelfUpdated(true);
    if (result.code === 0 && /Updated pi from/.test(result.output)) {
      // pi itself changed on disk; the running process still holds the old
      // SDK, so the update badge would linger until relaunch. Restart now.
      setNotice("pi 업데이트 완료 — 새 버전으로 다시 시작합니다.");
      window.setTimeout(() => void window.piGui.restartApp(), 900);
      return;
    }
    // Package updates land on disk; idle open sessions reload them in place.
    const selfOnly = targets.length === 1 && targets[0] === "self";
    if (!selfOnly && result.code === 0) {
      const reload = await window.piGui.reloadSessions().catch(() => null);
      if (reload) {
        setNotice(
          `업데이트를 연 세션 ${reload.reloaded}트에 적용했습니다.${
            reload.busy.length > 0 ? ` 사용 중인 세션 ${reload.busy.length}트는 재시작/리로드 시 적용됩니다.` : ""
          }`,
        );
      }
    }
    setUpdateStatus(await window.piGui.checkUpdates().catch(() => null));
  };

  const openSkills = async (): Promise<void> => {
    setShowSkills(true);
    setSkillError(null);
    setSkillRows(await window.piGui.skillsList().catch(() => []));
    setSkillProfile(activeId ? await window.piGui.skillsProfile(activeId).catch(() => null) : null);
  };

  const installSkill = async (kind: "local" | "git" | "npm"): Promise<void> => {
    let spec = skillSpec.trim();
    if (kind === "local" && !spec) {
      spec = (await window.piGui.pickDir()) ?? "";
      if (!spec) return;
    }
    if (!spec) return;
    setSkillError(null);
    const result = await window.piGui.skillsInstall(kind, spec);
    if (!result.ok) setSkillError(result.error ?? "설치 실패");
    setSkillSpec("");
    setSkillRows(await window.piGui.skillsList().catch(() => []));
  };

  const toggleSkill = async (name: string, enabled: boolean): Promise<void> => {
    if (!activeId) return;
    setSkillError(null);
    const result = await window.piGui.skillsToggle(activeId, name, enabled);
    if (!result.ok) setSkillError(result.error ?? "토글 실패");
    setSkillProfile(await window.piGui.skillsProfile(activeId));
  };

  const removeSkill = async (name: string): Promise<void> => {
    if (!window.confirm(`스킬 ${name} 삭제할까요?`)) return;
    await window.piGui.skillsRemove(name);
    setSkillRows(await window.piGui.skillsList().catch(() => []));
  };

  const openMcp = async (): Promise<void> => {
    setShowMcp(true);
    setMcpError(null);
    setMcpRows(await window.piGui.mcpList().catch(() => []));
  };

  const addMcpServer = async (): Promise<void> => {
    setMcpError(null);
    const spec = mcpForm.command
      ? { command: mcpForm.command, args: mcpForm.args.trim() ? mcpForm.args.trim().split(/\s+/) : undefined, exposure: mcpForm.exposure as "direct" }
      : { url: mcpForm.url, exposure: mcpForm.exposure as "direct" };
    const result = await window.piGui.mcpAdd(mcpForm.name.trim(), spec);
    if (!result.ok) setMcpError(result.error ?? "추가 실패");
    setMcpRows(await window.piGui.mcpList().catch(() => []));
  };

  const refreshMcpStatus = async (): Promise<void> => {
    setMcpError(null);
    const result = await window.piGui.mcpStatus();
    setMcpOutput(result.output);
  };

  const forkSession = async (sessionId: string): Promise<void> => {
    const result = await window.piGui.forkSession(sessionId);
    if (!result.ok || !result.meta) {
      setError(result.error ?? "fork failed");
      return;
    }
    messageCache.current.delete(result.meta.sessionId);
    await refreshSessions();
    await refreshSaved();
    await openSessionById(result.meta.sessionId);
  };

  const exportSession = async (sessionId: string): Promise<void> => {
    const outputPath = await window.piGui.saveHtmlDialog();
    if (!outputPath) return;
    const result = await window.piGui.exportSession(sessionId, outputPath);
    if (!result.ok) setError(result.error ?? "export failed");
    else setError(null);
  };

  const toggleTheme = async (): Promise<void> => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.body.dataset.theme = next;
    await window.piGui.setConfig({ theme: next });
  };


  const updateCount =
    (updateStatus?.self.updateAvailable ? 1 : 0) + (updateStatus?.packages.filter((p) => p.updateAvailable).length ?? 0);

  const openSettingsModal = (): void => {
    setShowSettings(true);
    setSettingsSaved(false);
    void window.piGui.authProviders().then(setProviderRows).catch(() => setProviderRows([]));
    void window.piGui.settingsGet().then((s) =>
      setSettingsForm({
        defaultProvider: s.defaultProvider ?? "",
        defaultModel: s.defaultModel ?? "",
        defaultThinkingLevel: s.defaultThinkingLevel ?? "medium",
        hideThinkingBlock: Boolean(s.hideThinkingBlock),
        enableSkillCommands: s.enableSkillCommands !== false,
        steeringMode: s.steeringMode ?? "all",
        followUpMode: s.followUpMode ?? "all",
        defaultProjectTrust: s.defaultProjectTrust ?? "ask",
      }),
    );
  };

  const runSlash = async (raw: string): Promise<void> => {
    const [cmd, ...rest] = raw.slice(1).split(/\s+/);
    const arg = rest.join(" ").trim();
    switch (cmd) {
      case "settings":
        openSettingsModal();
        break;
      case "model": {
        if (!arg) {
          setNotice("사용법: /model <provider/model>");
          break;
        }
        const changed = await changeModel(arg);
        setNotice(changed ? `모델 변경: ${arg}` : `모델 변경 실패: ${arg}`);
        break;
      }
      case "thinking": {
        if (!(THINKING_LEVELS as string[]).includes(arg)) {
          setNotice(`사용법: /thinking <${THINKING_LEVELS.join("|")}>`);
          break;
        }
        await changeThinking(arg as ThinkingLevelOption);
        setNotice(`Thinking: ${arg}`);
        break;
      }
      case "compact":
        await doCompact();
        break;
      case "name": {
        if (!activeId || !arg) {
          setNotice("사용법: /name <이름>");
          break;
        }
        const result = await window.piGui.renameSession(activeId, arg);
        if (!result.ok) setError(result.error ?? "rename failed");
        else setNotice(`이름: ${arg}`);
        await refreshSessions();
        break;
      }
      case "export": {
        if (!activeId) break;
        if (arg) {
          const result = await window.piGui.exportSession(activeId, arg);
          if (!result.ok) setError(result.error ?? "export failed");
          else setNotice(`내보내기: ${arg}`);
        } else {
          await exportSession(activeId);
        }
        break;
      }
      case "new":
        await newSession();
        break;
      case "fork":
        if (activeId) await forkSession(activeId);
        break;
      case "clone":
        if (activeId) {
          await forkSession(activeId);
          setNotice("현재 위치에서 세션 복제됨");
        }
        break;
      case "session": {
        const meta = sessions.find((s) => s.sessionId === activeId);
        if (!meta) {
          setNotice("세션 없음");
          break;
        }
        setNotice(
          `세션: ${meta.name ?? meta.cwd} · 모델: ${meta.modelName ?? meta.modelId ?? "?"} · thinking: ${meta.thinking ?? "?"} · 메시지: ${meta.messageCount} · 컨텍스트: ${contextPercent !== null ? `${contextPercent.toFixed(1)}%` : "?"}`,
        );
        break;
      }
      case "copy": {
        const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
        const text = (lastAssistant?.segments ?? [])
          .filter((s) => s.type === "text")
          .map((s) => s.text)
          .join("\n");
        if (text) {
          await navigator.clipboard.writeText(text);
          setNotice("마지막 답변을 복사했습니다.");
        } else {
          setNotice("복사할 답변이 없습니다.");
        }
        break;
      }
      case "resume":
        setShowSaved(true);
        setNotice("저장된 세션 목록을 펼쳤습니다.");
        break;
      case "reload": {
        const reload = await window.piGui.reloadSessions();
        setSkillRows(await window.piGui.skillsList().catch(() => []));
        setMcpRows(await window.piGui.mcpList().catch(() => []));
        await refreshSlashCommands();
        setNotice(
          `스킬/MCP/확장 명령어를 새로고침했습니다. 세션 ${reload.reloaded}트를 리로드했습니다.${
            reload.busy.length > 0 ? ` (사용 중 ${reload.busy.length}트 제외)` : ""
          }`,
        );
        break;
      }
      case "trust": {
        if (activeMeta) {
          await window.piGui.trustSet(activeMeta.cwd, true);
          setTrust({ required: true, trusted: true });
          setNotice(`프로젝트 신뢰 저장됨: ${activeMeta.cwd}`);
        }
        break;
      }
      case "hotkeys":
        setNotice("Ctrl+N 새 세션 · Esc 중단 · Enter 전송 · / 명령어");
        break;
      case "changelog":
        setShowUpdates(true);
        break;
      default: {
        // Not a GUI builtin: hand the raw text to the session so the SDK
        // expands prompt templates / skill commands and runs extension commands.
        if (!activeId) {
          setNotice("세션이 필요합니다.");
          break;
        }
        updateActiveCache((prev) => [...prev, { id: nextId("user"), role: "user", text: raw }]);
        const result = await window.piGui.prompt(activeId, raw);
        if (!result.ok) setError(result.error ?? `명령어 실행 실패: /${cmd}`);
        break;
      }
    }
  };

  const activeIdRef = useRef<string | null>(null);
  const messageCache = useRef<Map<string, Msg[]>>(new Map());
  const assistantIdRef = useRef<string | null>(null);
  // Last provider/model failure seen in a run; surfaced when auto-retries give up.
  const pendingModelErrorRef = useRef<string | null>(null);
  const deltaBuffer = useRef<{ text: string; thinking: string }>({ text: "", thinking: "" });
  const flushScheduled = useRef(false);
  // Turn timing for the "Worked for …" label.
  const turnStartRef = useRef<number | null>(null);
  const pendingHeadRef = useRef(false);
  const headIdRef = useRef<string | null>(null);
  // Maps sessionId → (toolcall contentIndex → tool call id) so streaming args reach the right pill.
  const toolCallIds = useRef<Map<string, Map<number, string>>>(new Map());
  const histories = useRef<Map<string, { items: string[]; idx: number }>>(new Map());
  const listRef = useRef<HTMLDivElement>(null);

  activeIdRef.current = activeId;

  const refreshSessions = useCallback(async () => {
    setSessions(await window.piGui.getSessions());
  }, []);

  const refreshSaved = useCallback(async () => {
    try {
      setSaved(await window.piGui.listSavedSessions());
    } catch (err) {
      console.error(err);
    }
  }, []);

  const refreshStats = useCallback(async (sessionId: string | null) => {
    if (!sessionId) {
      setStats(null);
      return;
    }
    setStats(await window.piGui.getStats(sessionId));
  }, []);

  const loadMessages = useCallback(async (sessionId: string) => {
    const cached = messageCache.current.get(sessionId);
    if (cached) {
      setMessages(cached);
      return;
    }
    const raw = await window.piGui.getMessages(sessionId);
    const msgs = historyToMsgs(raw);
    messageCache.current.set(sessionId, msgs);
    setMessages(msgs);
  }, []);

  useEffect(() => {
    void window.piGui.listModels().then(setModels).catch(() => setModels([]));
    void refreshSaved();

    const updateCache = (sessionId: string, updater: (prev: Msg[]) => Msg[]): void => {
      setMessages((prev) => {
        const next = updater(prev);
        messageCache.current.set(sessionId, next);
        return next;
      });
    };

    // Batch streaming deltas: one setState per ~60ms instead of one per token.
    const flushDeltas = (sessionId: string): void => {
      const buf = deltaBuffer.current;
      const text = buf.text;
      const thinking = buf.thinking;
      buf.text = "";
      buf.thinking = "";
      if (!text && !thinking) return;
      const id = assistantIdRef.current;
      if (!id) return;
      updateCache(sessionId, (prev) =>
        prev.map((msg) => {
          if (msg.id !== id || !msg.segments) return msg;
          let segments = msg.segments;
          if (thinking) {
            const last = segments[segments.length - 1];
            segments =
              last && last.type === "thinking"
                ? [...segments.slice(0, -1), { type: "thinking" as const, text: last.text + thinking }]
                : [...segments, { type: "thinking" as const, text: thinking }];
          }
          if (text) {
            const last = segments[segments.length - 1];
            segments =
              last && last.type === "text"
                ? [...segments.slice(0, -1), { type: "text" as const, text: last.text + text }]
                : [...segments, { type: "text" as const, text }];
          }
          return { ...msg, segments };
        }),
      );
    };
    const scheduleDeltaFlush = (sessionId: string): void => {
      if (flushScheduled.current) return;
      flushScheduled.current = true;
      setTimeout(() => {
        flushScheduled.current = false;
        flushDeltas(sessionId);
      }, 60);
    };

    const unsubscribe = window.piGui.onEvent((envelope: PiEventEnvelope) => {
      const { sessionId, event } = envelope;
      const isActive = sessionId === activeIdRef.current;

      if (event.type === "agent_start" || event.type === "agent_settled") {
        void refreshSessions();
        if (event.type === "agent_settled") {
          flushDeltas(sessionId);
          assistantIdRef.current = null;
          if (pendingModelErrorRef.current) {
            setError(`모델 오류: ${pendingModelErrorRef.current} (자동 재시도 소진)`);
            pendingModelErrorRef.current = null;
          }
          void refreshStats(sessionId === activeIdRef.current ? sessionId : activeIdRef.current);
        }
      }

      if (!isActive) return;
      switch (event.type) {
        case "message_start":
          if (event.message.role === "assistant") {
            const failure = (event.message as { errorMessage?: string }).errorMessage;
            if (failure) pendingModelErrorRef.current = failure;
            const id = nextId("assistant");
            assistantIdRef.current = id;
            updateCache(sessionId, (prev) => {
              const next = [...prev];
              const head = pendingHeadRef.current
                ? { id: nextId("turn"), role: "turn-head" as const, durationMs: undefined }
                : null;
              if (head) {
                pendingHeadRef.current = false;
                headIdRef.current = head.id;
              }
              next.push({ id, role: "assistant", segments: [] });
              if (head) next.splice(next.length - 1, 0, head);
              return next;
            });
          } else if (event.message.role === "user") {
            // Covers idle prompts and queued follow-ups/steering delivered into the run.
            updateCache(sessionId, (prev) => [
              ...prev,
              { id: nextId("user"), role: "user" as const, text: messageTextOf(event.message.content) },
            ]);
          }
          break;
        case "message_update": {
          const update = event.assistantMessageEvent;
          if (update.type === "text_delta" && assistantIdRef.current) {
            deltaBuffer.current.text += update.delta;
            scheduleDeltaFlush(sessionId);
          } else if (update.type === "thinking_delta" && assistantIdRef.current) {
            deltaBuffer.current.thinking += update.delta;
            scheduleDeltaFlush(sessionId);
          } else if (update.type === "error") {
            // Provider/model failures mid-run (missing auth, unknown model, …).
            const detail = (update as { errorMessage?: string }).errorMessage ?? "모델 응답 오류";
            setError(`모델 오류: ${detail}`);
          } else if (update.type === "toolcall_start") {
            // Show the tool pill as soon as the model starts calling the tool.
            // pi-ai sends {contentIndex, partial}; id/name live in the partial content block.
            let indexMap = toolCallIds.current.get(sessionId);
            if (!indexMap) {
              indexMap = new Map();
              toolCallIds.current.set(sessionId, indexMap);
            }
            const block = (update.partial?.content?.[update.contentIndex] ?? {}) as { id?: string; name?: string };
            const toolId = block.id ?? `tc-${update.contentIndex}`;
            indexMap.set(update.contentIndex, toolId);
            updateCache(sessionId, (prev) => [
              ...prev,
              { id: `tool-${toolId}`, role: "tool", toolName: block.name ?? "", toolArgs: "", toolStartMs: Date.now() },
            ]);
          } else if (update.type === "toolcall_delta") {
            const toolId = toolCallIds.current.get(sessionId)?.get(update.contentIndex);
            if (!toolId) break;
            updateCache(sessionId, (prev) =>
              prev.map((msg) => (msg.id === `tool-${toolId}` ? { ...msg, toolArgs: (msg.toolArgs ?? "") + update.delta } : msg)),
            );
          } else if (update.type === "toolcall_end") {
            const indexMap = toolCallIds.current.get(sessionId);
            const oldId = indexMap?.get(update.contentIndex);
            const realId = (update.toolCall as { id?: string }).id;
            const name = (update.toolCall as { name?: string }).name;
            if (oldId && realId && oldId !== realId) indexMap?.set(update.contentIndex, realId);
            const targetId = realId ?? oldId;
            if (!targetId) break;
            updateCache(sessionId, (prev) =>
              prev.map((msg) =>
                msg.id === `tool-${oldId ?? targetId}`
                  ? {
                      ...msg,
                      id: `tool-${targetId}`,
                      toolName: msg.toolName || name || "",
                      toolArgs: JSON.stringify((update.toolCall as { arguments?: unknown }).arguments ?? {}, null, 2),
                    }
                  : msg,
              ),
            );
          }
          break;
        }
        case "auto_retry_start": {
          // Server down / provider failure: SDK retries silently, so surface it.
          const attempt = (event as { attempt?: number }).attempt ?? 0;
          const max = (event as { maxAttempts?: number }).maxAttempts ?? 0;
          const delay = (event as { delayMs?: number }).delayMs ?? 0;
          const failure = (event as { errorMessage?: string }).errorMessage ?? "모델 연결 실패";
          setNotice(`모델 연결 실패 — 자동 재시도 ${attempt}/${max} (${Math.round(delay / 1000)}초 후): ${failure}`);
          break;
        }
        case "turn_start":
          turnStartRef.current = Date.now();
          // The collapsible "Worked for …" header is inserted in front of this
          // turn's first assistant message (see message_start), because queued
          // follow-ups fire their own turn_start/turn_end while the previous
          // turn is still settling — inserting at turn_end would place the
          // header before the wrong block.
          pendingHeadRef.current = true;
          break;
        case "turn_end": {
          // Fill in the duration of the header opened at message_start.
          const started = turnStartRef.current;
          const headId = headIdRef.current;
          turnStartRef.current = null;
          headIdRef.current = null;
          if (started !== null && headId !== null) {
            const durationMs = Date.now() - started;
            updateCache(sessionId, (prev) =>
              prev.map((m) => (m.id === headId ? { ...m, durationMs } : m)),
            );
          }
          break;
        }
        case "queue_update": {
          // Queue chips above the composer; bubbles appear only when dispatched.
          if (isActive) setQueued({ steering: [...event.steering], followUp: [...event.followUp] });
          break;
        }
        case "tool_execution_start":
          updateCache(sessionId, (prev) => {
            const existing = prev.some((msg) => msg.id === `tool-${event.toolCallId}`);
            if (existing) {
              // Pill was already shown at toolcall_start; keep it, fill args if empty.
              return prev.map((msg) =>
                msg.id === `tool-${event.toolCallId}`
                  ? { ...msg, toolArgs: msg.toolArgs || JSON.stringify(event.args ?? {}, null, 2) }
                  : msg,
              );
            }
            return [
              ...prev,
              {
                id: `tool-${event.toolCallId}`,
                role: "tool",
                toolName: event.toolName,
                toolArgs: JSON.stringify(event.args ?? {}, null, 2),
                toolStartMs: Date.now(),
              },
            ];
          });
          break;
        case "tool_execution_end": {
          const resultText =
            typeof event.result === "string" ? event.result : JSON.stringify(event.result ?? "", null, 2);
          updateCache(sessionId, (prev) =>
            prev.map((msg) =>
              msg.id === `tool-${event.toolCallId}`
                ? {
                    ...msg,
                    toolResult: resultText,
                    toolError: event.isError,
                    // GUI-measured: pill creation → result covers arg streaming + execution,
                    // while event.durationMs is only the execution slice (often 0.0s).
                    durationMs: msg.toolStartMs !== undefined ? Date.now() - msg.toolStartMs : event.durationMs,
                  }
                : msg,
            ),
          );
          break;
        }
        case "compaction_start":
          setCompacting(true);
          updateCache(sessionId, (prev) => [...prev, { id: nextId("system"), role: "system", text: "컴팩션 진행 중…" }]);
          break;
        case "compaction_end":
          setCompacting(false);
          updateCache(sessionId, (prev) =>
            prev.map((msg) => (msg.role === "system" && msg.text === "컴팩션 진행 중…" ? { ...msg, text: "컴팩션 완료" } : msg)),
          );
          break;
        default:
          break;
      }
    });

    window.piGui
      .restoreSession()
      .then(async (result) => {
        if (!result.ok || !result.meta) {
          setError(result.error ?? "session create failed");
          return;
        }
        await refreshSessions();
        setActiveId(result.meta.sessionId);
        await loadMessages(result.meta.sessionId);
        await refreshStats(result.meta.sessionId);
      })
      .catch((err: unknown) => setError(String(err)));

    const onKey = (event: KeyboardEvent): void => {
      if (extUiRef.current !== null) {
        // In-GUI ext dialog owns the keyboard while open (Esc cancels).
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          answerExtUi(null);
        }
        return;
      }
      if (extCustomRef.current !== null) {
        event.preventDefault();
        event.stopPropagation();
        void window.piGui.extCustomKey(activeIdRef.current ?? "", keyDataFromEvent(event));
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        void newSession();
      } else if (event.ctrlKey && event.key === "Enter") {
        // Steer into the running turn (works even when the composer is unfocused).
        const target = event.target as HTMLElement | null;
        if (!target?.closest("textarea")) {
          event.preventDefault();
          void sendRef.current?.(true);
        }
      } else if (event.ctrlKey && event.key.toLowerCase() === "t") {
        // pi default: toggle thinking blocks.
        event.preventDefault();
        setThinkingOverride((prev) => !(prev ?? busyRef.current));
      } else if (event.ctrlKey && event.key.toLowerCase() === "o") {
        // pi default: toggle tool call blocks (default open while running/errored).
        event.preventDefault();
        setToolsOverride((prev) => !(prev ?? busyRef.current));
      } else if (event.key === "Escape") {
        const id = activeIdRef.current;
        if (id) void window.piGui.abort(id);
      }
    };
    window.addEventListener("keydown", onKey);

    const offActivate = window.piGui.onActivate((sessionId) => {
      void openSessionById(sessionId);
    });

    const offNotice = window.piGui.onNotice((_sessionId, message, type) => {
      setNotice(type === "error" ? message : message);
    });

    const offExtCustom = window.piGui.onExtCustom((_sessionId, lines) => {
      setExtCustomLines(lines);
    });

    const offUiRequest = window.piGui.onUiRequest((_sessionId, payload) => {
      setExtUi(payload);
      setExtUiValue(payload.kind === "editor" ? payload.placeholder ?? "" : "");
    });

    return () => {
      unsubscribe();
      offActivate();
      offNotice();
      offExtCustom();
      offUiRequest();
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!stickBottomRef.current) return;
    // Heights settle one frame after the message lands (ResizeObserver +
    // rAF batch); scroll on the next frame so scrollHeight is final.
    const raf = requestAnimationFrame(() => {
      listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
    });
    return () => cancelAnimationFrame(raf);
  }, [messages]);

  // Glue to the bottom on any content-height change (streaming, expanding a
  // worked group / thinking block) while the user is pinned to the bottom.
  // The messages effect above misses height changes that don't add messages.
  useEffect(() => {
    const el = listRef.current;
    const column = el?.firstElementChild as HTMLElement | null;
    if (!el || !column || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (stickBottomRef.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(column);
    return () => observer.disconnect();
  }, []);

  // Group messages into turns: the "turn-head" marker is inserted in front of the
  // answer it produced (between question and answer), so it opens a new group
  // rather than closing the one before it. A user question likewise opens a new
  // group, keeping each answer under its own question even when a queued
  // follow-up is delivered while the previous turn is still rendering.
  const turnGroups = useMemo<Array<{ head: Msg | null; items: Msg[] }>>(() => {
    const groups: Array<{ head: Msg | null; items: Msg[] }> = [];
    let cur: { head: Msg | null; items: Msg[] } = { head: null, items: [] };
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
    // Turns without an assistant answer are not interesting on their own: merge them
    // into the next group that has one (durations add up), so a long tool chain
    // shows a single "Worked for …" group above the answer it produced.
    const hasText = (group: { items: Msg[] }): boolean =>
      group.items.some((msg) => msg.role === "assistant" && (msg.segments ?? []).some((s) => s.type === "text"));
    const merged: Array<{ head: Msg | null; items: Msg[] }> = [];
    for (const group of groups) {
      const prev = merged[merged.length - 1];
      if (prev && !hasText(prev)) {
        prev.items = [...prev.items, ...group.items];
        const heads = [prev.head, group.head].filter((h): h is Msg => h !== null);
        const total = heads.reduce((sum, h) => sum + (h.durationMs ?? 0), 0);
        const lastHead = group.head ?? prev.head;
        prev.head = lastHead ? { ...lastHead, durationMs: total } : null;
      } else {
        merged.push({ head: group.head, items: [...group.items] });
      }
    }
    return merged;
  }, [messages]);

  const savedRef = useRef<SavedSessionInfo[]>([]);
  savedRef.current = saved;
  const termTabsRef = useRef<TermTabState[]>([]);
  termTabsRef.current = termTabs;
  const messagesRef = useRef<Msg[]>([]);
  messagesRef.current = messages;

  useEffect(() => {
    if (!window.piGui.isTestMode) return;
    (window as unknown as Record<string, unknown>).__piGuiTest = {
      pasteImage: (dataUrl: string, name = "pasted.png"): void => {
        const textarea = document.querySelector("textarea");
        if (!textarea) return;
        const comma = dataUrl.indexOf(",");
        const binary = atob(dataUrl.slice(comma + 1));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const file = new File([bytes], name, { type: "image/png" });
        const dt = new DataTransfer();
        dt.items.add(file);
        textarea.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
      },
      typeText: (text: string): void => {
        const textarea = document.querySelector("textarea") as HTMLTextAreaElement | null;
        if (!textarea) return;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
        setter?.call(textarea, text);
        textarea.dispatchEvent(new Event("input", { bubbles: true }));
      },
      send: (): void => {
        (document.querySelector("form.composer-card") as HTMLFormElement | null)?.requestSubmit();
      },
      openUpdates: (): void => {
        setShowUpdates(true);
      },
      expandSaved: (): void => {
        setShowSaved(true);
      },
      collapseFolder: (name: string): void => {
        setCollapsedFolders((prev) => new Set(prev).add(name));
      },
      forceHover: (): void => {
        const rows = document.querySelectorAll(".session-item");
        rows[1]?.classList.add("hovered");
      },
      openSettings: (): void => {
        openSettingsModal();
      },
      termTabs: (): string[] => termTabsRef.current.map((t) => t.id),
      dumpMsgs: (): Array<{ role: string; text: string }> =>
        messagesRef.current.map((m) => ({
          role: m.role,
          text: String(m.text ?? (m.segments?.[0]?.text ?? "")).slice(0, 24),
        })),
      termWrite: (tabId: string, data: string): void => {
        void window.piGui.termWrite(tabId, data);
      },
      showSavedTooltip: (): void => {
        const first = savedRef.current[0];
        if (first)
          setHoverInfo({
            title: first.name ?? first.firstMessage ?? first.id,
            folder: first.cwd.split(/[\\/]/).filter(Boolean).pop() ?? "",
            meta: `Updated ${new Date(first.modified).toLocaleDateString("ko-KR")}`,
            x: 250,
            y: 320,
          });
      },
      runUpdateTargets: (targets: string[]): void => {
        void runUpdate(targets);
      },
      showError: (message: string): void => {
        setError(message);
      },
    };
  }, []);

  const activeMeta = sessions.find((s) => s.sessionId === activeId);
  const busy = activeMeta?.busy ?? false;

  // On busy -> idle, the thinking section collapses over 0.22s and the
  // total height shrinks; re-glue once it settles so the view lands on
  // this turn's answer instead of a transient mid-chat position.
  // (Declared after `busy`: the deps array is evaluated during render.)
  const prevBusyScrollRef = useRef(false);
  useEffect(() => {
    const wasBusy = prevBusyScrollRef.current;
    prevBusyScrollRef.current = busy;
    if (!wasBusy || busy) return;
    const t = window.setTimeout(() => {
      // Only re-glue if the user was still pinned to the bottom: if they
      // scrolled up to read earlier content during streaming, leave them
      // where they are instead of yanking the view to the new answer.
      if (stickBottomRef.current && listRef.current) {
        listRef.current.scrollTop = listRef.current.scrollHeight;
      }
    }, 280);
    return () => window.clearTimeout(t);
  }, [busy]);
  busyRef.current = busy;

  // External writes to the session file (turns made in the embedded terminal TUI)
  // refresh the GUI view. While the GUI streams itself, the change is remembered
  // and applied as soon as the turn ends, so nothing is missed.
  const reloadExternal = useCallback(async (id: string) => {
    const raw = await window.piGui.getMessages(id);
    const msgs = historyToMsgs(raw);
    messageCache.current.set(id, msgs);
    setMessages(msgs);
  }, []);
  const pendingExternalRef = useRef(false);
  useEffect(() => {
    if (!activeId) return;
    const off = window.piGui.onSessionExternal((id: string) => {
      if (id !== activeId) return;
      if (busyRef.current) {
        pendingExternalRef.current = true;
        return;
      }
      void reloadExternal(id).catch(() => {});
    });
    void window.piGui.watchSession(activeId);
    return off;
  }, [activeId, reloadExternal]);

  // Sync markers (user/turn) are written by the main process from the session
  // event stream; here we only apply TUI writes that arrived while streaming.
  const prevBusyRef = useRef(false);
  useEffect(() => {
    if (busy) {
      prevBusyRef.current = true;
      return;
    }
    if (!prevBusyRef.current) return;
    prevBusyRef.current = false;
    if (!activeId) return;
    if (pendingExternalRef.current) {
      // The TUI wrote while the GUI was streaming: pull those entries into the
      // session context (linearized), then refresh the view.
      pendingExternalRef.current = false;
      void (async () => {
        await window.piGui.resyncSession(activeId).catch(() => {});
        await reloadExternal(activeId).catch(() => {});
      })();
    }
  }, [busy, activeId, reloadExternal]);

  const openSessionById = useCallback(
    async (sessionId: string) => {
      setActiveId(sessionId);
      assistantIdRef.current = null;
      stickBottomRef.current = true;
      setQueued({ steering: [], followUp: [] });
      await loadMessages(sessionId);
      setSwitching(false);
      await refreshStats(sessionId);
    },
    [loadMessages, refreshStats],
  );

  const createInDir = async (cwd: string): Promise<void> => {
    setSelectedPath(null);
    setMessages([]);
    setSwitching(true);
    const result = await window.piGui.createSession(cwd);
    if (!result.ok || !result.meta) {
      setError(result.error ?? "session create failed");
      setSwitching(false);
      return;
    }
    messageCache.current.delete(result.meta.sessionId);
    await refreshSessions();
    await refreshSaved();
    await openSessionById(result.meta.sessionId);
  };

  const newSession = async (): Promise<void> => {
    const cwd = await window.piGui.pickDir();
    if (!cwd) return;
    await createInDir(cwd);
  };

  const openSaved = async (info: SavedSessionInfo): Promise<void> => {
    // Highlight + blank the chat immediately; the open itself can take a while.
    setSelectedPath(info.path);
    setMessages([]);
    setSwitching(true);
    // Already open: just switch to it instead of opening a duplicate.
    const alreadyOpen = sessions.find((s) => s.path === info.path);
    if (alreadyOpen) {
      await openSessionById(alreadyOpen.sessionId);
      return;
    }
    const result = await window.piGui.openSession(info.path);
    if (!result.ok || !result.meta) {
      setError(result.error ?? "open failed");
      setSelectedPath(null);
      setSwitching(false);
      if (activeId) void loadMessages(activeId);
      return;
    }
    messageCache.current.delete(result.meta.sessionId);
    await refreshSessions();
    await refreshSaved();
    await openSessionById(result.meta.sessionId);
  };

  // Close only the live session (dispose); the saved file stays on disk.
  const closeSession = async (sessionId: string): Promise<void> => {
    cancelTooltip();
    const closing = sessions.find((s) => s.sessionId === sessionId);
    if (closing && selectedPath === closing.path) setSelectedPath(null);
    const result = await window.piGui.disposeSession(sessionId);
    if (!result.ok) setError(result.error ?? "close failed");
    messageCache.current.delete(sessionId);
    if (activeId === sessionId) {
      setActiveId(null);
      setMessages([]);
    }
    await refreshSessions();
  };

  const deleteSaved = async (info: SavedSessionInfo): Promise<void> => {
    if (!window.confirm("저장된 세션 파일을 삭제할까요?")) return;
    const result = await window.piGui.deleteSavedSession(info.path);
    if (!result.ok) setError(result.error ?? "delete failed");
    await refreshSaved();
  };

  // Delete every saved session file of one project (open sessions are kept).
  const deleteProject = async (cwd: string, infos: SavedSessionInfo[]): Promise<void> => {
    if (infos.length === 0) return;
    if (!window.confirm(`이 프로젝트의 저장된 세션 ${infos.length}개를 모두 삭제할까요? (열려 있는 세션은 유지됩니다)`)) return;
    let failed = 0;
    for (const info of infos) {
      const result = await window.piGui.deleteSavedSession(info.path);
      if (!result.ok) failed += 1;
    }
    if (failed > 0) setError(`${failed}개 세션 삭제 실패`);
    setProjectMenuCwd(null);
    removeProjectPref(cwd);
    await refreshSaved();
  };

  const getHistory = (sessionId: string | null): { items: string[]; idx: number } => {
    if (!sessionId) return { items: [], idx: -1 };
    let h = histories.current.get(sessionId);
    if (!h) {
      h = { items: [], idx: -1 };
      histories.current.set(sessionId, h);
    }
    return h;
  };

  const moveHistory = (dir: 1 | -1): boolean => {
    const h = getHistory(activeId);
    if (h.items.length === 0) return false;
    if (dir === 1) {
      if (h.idx === -1) {
        if (input.trim() !== "") return false;
        h.idx = 0;
      } else {
        h.idx = Math.min(h.idx + 1, h.items.length - 1);
      }
      setInput(h.items[h.idx]);
      return true;
    }
    if (h.idx === -1) return false;
    h.idx -= 1;
    setInput(h.idx >= 0 ? h.items[h.idx] : "");
    return true;
  };

  const send = async (steer = false): Promise<void> => {
    const text = input.trim();
    if (text.startsWith("/")) {
      if (!text.slice(1).trim()) return;
      setInput("");
      setSlashIdx(0);
      await runSlash(text);
      return;
    }
    if ((!text && attachments.length === 0) || !activeId) return;
    setInput("");
    if (text) {
      const h = getHistory(activeId);
      h.items = [text, ...h.items.filter((x) => x !== text)].slice(0, 100);
      h.idx = -1;
    }
    setError(null);
    const imageAttachments = attachments
      .filter((chip) => chip.kind === "image" && chip.data && chip.mimeType)
      .map((chip) => ({ data: chip.data as string, mimeType: chip.mimeType as string }));
    const filePaths = attachments.filter((chip) => chip.kind === "file" && chip.path).map((chip) => chip.path);
    const sessionRefs = attachments
      .filter((chip) => chip.kind === "session" && chip.path)
      .map((chip) => `- 세션 참조: ${chip.path}${chip.meta ? ` (${chip.meta})` : ""}`);
    let finalText = text;
    if (filePaths.length > 0) {
      finalText = `${finalText}${finalText ? "\n\n" : ""}첨부 파일:\n${filePaths.map((p) => `- ${p}`).join("\n")}`;
    }
    if (sessionRefs.length > 0) {
      finalText = `${finalText}${finalText ? "\n\n" : ""}참조 세션:\n${sessionRefs.join("\n")}`;
    }
    if (steer && busy) setNotice("스티어로 전송: 현재 턴의 도구 실행 후 주입됩니다.");
    setAttachments([]);
    stickBottomRef.current = true;
    // Second marker right after the user entry so the TUI bridge replays the
    // user message in real time (the turn-end marker closes the batch).
    // The user bubble appears when the message starts (message_start event),
    // so queued follow-ups only reach the chat when their turn comes.
    const result = await window.piGui.prompt(activeId, finalText, imageAttachments);
    if (!result.ok) setError(result.error ?? "prompt failed");
  };

  // send() closes over fresh state; the mount-time keydown listener needs a ref to it.
  const sendRef = useRef<((steer?: boolean) => Promise<void>) | null>(null);
  sendRef.current = send;

  const addImageFile = async (file: File): Promise<void> => {
    const dataUrl = await readAsDataUrl(file);
    const comma = dataUrl.indexOf(",");
    setAttachments((prev) => [
      ...prev,
      {
        id: nextId("att"),
        kind: "image",
        name: file.name || "clipboard.png",
        data: dataUrl.slice(comma + 1),
        mimeType: file.type || "image/png",
        url: dataUrl,
      },
    ]);
  };

  const addSessionRef = (payload: string): void => {
    try {
      const info = JSON.parse(payload) as { path?: string; id?: string; name?: string; meta?: string };
      if (!info.path) return;
      setAttachments((prev) => [
        ...prev,
        {
          id: nextId("att"),
          kind: "session",
          name: info.name ?? info.id ?? info.path.split(/[\\/]/).pop() ?? info.path,
          path: info.path,
          meta: info.meta,
        },
      ]);
    } catch {
      // ignore malformed drag payload
    }
  };

  const openTermTab = (command?: string[], title?: string): void => {
    if (!activeMeta && !command) return;
    const id = `term-${nextId("t")}`;
    setTermTabs((prev) => [
      ...prev,
      {
        id,
        title: title ?? activeMeta?.name ?? activeMeta?.cwd.split(/[\\/]/).pop() ?? "터미널",
        cwd: activeMeta?.cwd ?? ".",
        sessionPath: activeMeta?.path,
        command,
      },
    ]);
    setActiveTermId(id);
    setShowTerm(true);
  };

  const closeTermTab = (tabId: string): void => {
    setTermTabs((prev) => {
      const next = prev.filter((tab) => tab.id !== tabId);
      setActiveTermId((current) => (current === tabId ? (next.length > 0 ? next[next.length - 1].id : null) : current));
      if (next.length === 0) setShowTerm(false);
      return next;
    });
  };

  const addFiles = async (files: File[]): Promise<void> => {
    for (const file of files) {
      if (isImageFile(file.name, file.type)) {
        await addImageFile(file);
      } else {
        const path = (file as File & { path?: string }).path;
        setAttachments((prev) => [...prev, { id: nextId("att"), kind: "file", name: file.name, path }]);
      }
    }
  };

  const pickFiles = async (): Promise<void> => {
    const paths = await window.piGui.pickFiles();
    for (const filePath of paths) {
      const lower = filePath.toLowerCase();
      if ([...IMAGE_EXT].some((ext) => lower.endsWith(ext))) {
        const { data, mimeType } = await window.piGui.readFileAsBase64(filePath);
        setAttachments((prev) => [
          ...prev,
          { id: nextId("att"), kind: "image", name: filePath.split(/[\\/]/).pop() ?? filePath, data, mimeType, url: `data:${mimeType};base64,${data}` },
        ]);
      } else {
        setAttachments((prev) => [...prev, { id: nextId("att"), kind: "file", name: filePath.split(/[\\/]/).pop() ?? filePath, path: filePath }]);
      }
    }
  };

  const updateActiveCache = (updater: (prev: Msg[]) => Msg[]): void => {
    const id = activeIdRef.current;
    if (!id) return;
    setMessages((prev) => {
      const next = updater(prev);
      messageCache.current.set(id, next);
      return next;
    });
  };

  // Queue row actions: edit (pull into the editor), remove, or run now (abort current work first).
  const queueAction = async (kind: "steer" | "followUp", index: number, action: "edit" | "remove" | "run"): Promise<void> => {
    if (!activeId) return;
    const result = await window.piGui.queueEdit(activeId, kind, index, action);
    if (!result.ok) {
      setError(result.error ?? "큐 작업에 실패했습니다");
      return;
    }
    if (action === "edit" && result.text !== undefined) {
      setInput(result.text);
      (document.querySelector("textarea") as HTMLTextAreaElement | null)?.focus();
    }
  };

  const doCompact = async (): Promise<void> => {
    if (!activeId || compacting) return;
    setCompacting(true);
    const result = await window.piGui.compact(activeId);
    setCompacting(false);
    if (!result.ok) setError(result.error ?? "compact failed");
    await refreshStats(activeId);
  };

  const changeModel = async (value: string): Promise<boolean> => {
    if (!activeId || !value) return false;
    const slash = value.indexOf("/");
    const result = await window.piGui.setModel(activeId, value.slice(0, slash), value.slice(slash + 1));
    if (!result.ok) {
      setError(result.error ?? "model change failed");
      await refreshSessions();
      return false;
    }
    await refreshSessions();
    return true;
  };

  const changeThinking = async (value: ThinkingLevelOption): Promise<void> => {
    if (!activeId) return;
    const result = await window.piGui.setThinking(activeId, value);
    if (!result.ok) setError(result.error ?? "thinking change failed");
    await refreshSessions();
  };

  const contextPercent = stats?.contextPercent ?? null;

  const refreshSlashCommands = useCallback(async (): Promise<void> => {
    if (!activeId) {
      setDynamicCommands([]);
      return;
    }
    setDynamicCommands(await window.piGui.slashCommands(activeId).catch(() => []));
  }, [activeId]);

  useEffect(() => {
    void refreshSlashCommands();
  }, [refreshSlashCommands]);

  // GUI builtins take priority; installed packages (prompt templates, extensions, skills) fill the rest.
  const slashCombined = useMemo<Array<{ name: string; description: string; hint?: string; source?: string }>>(() => {
    const taken = new Set(SLASH_COMMANDS.map((c) => c.name));
    return [
      ...SLASH_COMMANDS,
      ...dynamicCommands
        .filter((c) => !taken.has(c.name))
        .map((c) => ({ name: c.name, description: c.description, hint: c.hint, source: c.source })),
    ];
  }, [dynamicCommands]);

  // Parse "/cmd" (command mode) or "/cmd arg..." (argument mode) for CLI-style completion.
  const slashParse = useMemo(() => {
    if (!input.startsWith("/")) return null;
    const space = input.indexOf(" ");
    if (space === -1) return { cmd: input.slice(1), arg: null as string | null };
    return { cmd: input.slice(1, space), arg: input.slice(space + 1) };
  }, [input]);

  const slashMatches = useMemo(() => {
    if (!slashParse) return [];
    if (slashParse.arg === null) {
      return slashCombined.filter((c) => c.name.startsWith(slashParse.cmd.toLowerCase()));
    }
    // Argument mode: suggest values for known commands, like the CLI.
    const cmdEntry = slashCombined.find((c) => c.name === slashParse.cmd);
    if (!cmdEntry) return [];
    const prefix = slashParse.arg.toLowerCase();
    if (cmdEntry.name === "model") {
      return models
        .filter((m) => `${m.providerId}/${m.modelId}`.toLowerCase().includes(prefix))
        .slice(0, 50)
        .map((m) => ({ name: `${m.providerId}/${m.modelId}`, description: m.name }));
    }
    if (cmdEntry.name === "thinking") {
      return THINKING_LEVELS.filter((l) => l.startsWith(prefix)).map((l) => ({ name: l, description: "Thinking 강도" }));
    }
    return argMatches;
  }, [slashParse, slashCombined, models, argMatches]);

  // Extension-declared argument completions (generic: any installed extension).
  useEffect(() => {
    if (!slashParse || slashParse.arg === null || !activeId) {
      setArgMatches([]);
      return;
    }
    const cmd = slashParse.cmd;
    if (cmd === "model" || cmd === "thinking") {
      setArgMatches([]);
      return;
    }
    const entry = slashCombined.find((c) => c.name === cmd);
    if (!entry || entry.source === undefined) {
      setArgMatches([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void window.piGui
        .slashArgCompletions(activeId, cmd, slashParse.arg ?? "")
        .then(setArgMatches)
        .catch(() => setArgMatches([]));
    }, 150);
    return () => window.clearTimeout(timer);
  }, [slashParse, activeId, slashCombined]);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 8000);
    return () => clearTimeout(timer);
  }, [error]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  const displayName = (cwd: string): string =>
    projectPrefs[cwd]?.name ?? cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd;

  const savedGroups = useMemo(() => {
    const byRecent = (a: SavedSessionInfo, b: SavedSessionInfo): number =>
      new Date(b.modified).getTime() - new Date(a.modified).getTime();
    const sortItems = (list: SavedSessionInfo[]): SavedSessionInfo[] => {
      const copy = [...list];
      if (savedSort === "name") {
        copy.sort((a, b) =>
          (a.name || a.firstMessage || a.id).localeCompare(b.name || b.firstMessage || b.id, undefined, { sensitivity: "base" }),
        );
      } else if (savedSort === "oldest") {
        copy.sort((a, b) => -byRecent(a, b));
      } else {
        copy.sort(byRecent);
      }
      return copy;
    };
    // Group by the full cwd so same-named folders in different parents stay apart;
    // the display title comes from projectPrefs.name ?? folder leaf.
    const groups = new Map<string, SavedSessionInfo[]>();
    for (const info of saved) {
      const key = info.cwd || "(기타)";
      const list = groups.get(key) ?? [];
      list.push(info);
      groups.set(key, list);
    }
    const entries = [...groups.entries()].map(([cwd, infos]) => ({ cwd, infos: sortItems(infos) }));
    if (savedSort === "name") {
      entries.sort((a, b) => displayName(a.cwd).localeCompare(displayName(b.cwd), undefined, { sensitivity: "base" }));
    } else {
      const edge = (g: (typeof entries)[number]): number =>
        savedSort === "oldest"
          ? Math.min(...g.infos.map((i) => new Date(i.modified).getTime()))
          : Math.max(...g.infos.map((i) => new Date(i.modified).getTime()));
      entries.sort((a, b) => (savedSort === "oldest" ? edge(a) - edge(b) : edge(b) - edge(a)));
    }
    // Pinned projects float to the top, keeping the sort order within each tier.
    entries.sort((a, b) => Number(Boolean(projectPrefs[b.cwd]?.pinned)) - Number(Boolean(projectPrefs[a.cwd]?.pinned)));
    return { entries, flat: sortItems(saved) };
  }, [saved, savedSort, projectPrefs]);

  const renderSavedRow = (info: SavedSessionInfo, folder?: string): JSX.Element => {
    const selected = (selectedPath ?? activeMeta?.path) === info.path;
    const openMeta = sessions.find((m) => m.path === info.path);
    const renaming = renamingSessionPath === info.path;
    const commitSessionRename = async (): Promise<void> => {
      if (renamingSessionPath !== info.path) return;
      const name = sessionRenameDraft.trim();
      setRenamingSessionPath(null);
      if (name === (info.name ?? "")) return;
      const result = await window.piGui.renameSavedSession(info.path, name);
      if (!result.ok) {
        setError(result.error ?? "rename failed");
        return;
      }
      await refreshSaved();
      await refreshSessions();
    };
    return (
    <div
      key={info.path}
      className={`session-item saved session-row ${selected ? "selected" : ""}`}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(
          SESSION_MIME,
          JSON.stringify({ path: info.path, id: info.id, name: info.name ?? info.firstMessage ?? info.id, meta: `${info.messageCount}개 메시지` }),
        );
        event.dataTransfer.effectAllowed = "copy";
      }}
      onClick={() => void openSaved(info)}
      onMouseEnter={(e) =>
        scheduleTooltip({
          title: info.name ?? info.firstMessage ?? info.id,
          folder: folder ?? info.cwd,
          meta: `Updated ${new Date(info.modified).toLocaleDateString("ko-KR")}, ${new Date(info.modified).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" })}`,
          x: e.clientX,
          y: e.clientY,
        })
      }
      onMouseLeave={cancelTooltip}
    >
      {openMeta ? <span className="dot open" title="열려 있음" /> : null}
      {renaming ? (
        <input
          className="session-rename-input"
          autoFocus
          value={sessionRenameDraft}
          placeholder={info.firstMessage ?? info.id}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setSessionRenameDraft(e.target.value)}
          onBlur={() => void commitSessionRename()}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitSessionRename();
            if (e.key === "Escape") setRenamingSessionPath(null);
          }}
        />
      ) : (
        <span className="session-name">{info.name ?? info.firstMessage ?? info.id}</span>
      )}
      <span className="session-time">{relTime(info.modified)}</span>
      <span className="session-actions">
        {!renaming ? (
          <button
            title="세션 이름 변경"
            onClick={(e) => {
              e.stopPropagation();
              setSessionRenameDraft(info.name ?? "");
              setRenamingSessionPath(info.path);
            }}
          >
            <IconPencil />
          </button>
        ) : null}
        {openMeta ? (
          <button title="세션 닫기 (파일 유지)" onClick={(e) => { e.stopPropagation(); void closeSession(openMeta.sessionId); }}>
            <IconClose />
          </button>
        ) : null}
        <button title="파일 삭제" onClick={(e) => { e.stopPropagation(); void deleteSaved(info); }}>
          <IconTrash />
        </button>
      </span>
    </div>
    );
  };

  const providerOptions = useMemo(
    () => [...new Set(models.map((model) => model.providerId))].sort(),
    [models],
  );
  const modelOptionsForProvider = settingsForm.defaultProvider
    ? models.filter((model) => model.providerId === settingsForm.defaultProvider).map((model) => model.modelId)
    : models.map((model) => `${model.providerId}/${model.modelId}`);

  return (
    <div className="app">
      <aside className={`sidebar ${sidebarCollapsed ? "collapsed" : ""}`}>
        <div className="sidebar-brand">
          <span className="brand-mark">Pi Studio</span>
          <button className="icon-btn" title="사이드바 접기" onClick={() => setSidebarCollapsed(true)}>
            ☰
          </button>
        </div>
        <button
          className="new-chat"
          title="새 세션 (폴더 선택)"
          onClick={() => void newSession()}
        >
          + 새 세션
        </button>
        <div className="session-list">
          <div className="section-label saved-toggle saved-header">
            <span className="saved-toggle-label" onClick={() => setShowSaved((v) => !v)}>
              프로젝트
              <span className={`saved-toggle-arrow ${showSaved ? "open" : ""}`} aria-hidden="true">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </span>
            </span>
            <span className="saved-view-wrap">
              <button
                type="button"
                className="icon-btn saved-view-btn"
                title="정렬/보기"
                onClick={() => setSavedMenuOpen((v) => !v)}
              >
                <IconSort />
              </button>
              {savedMenuOpen ? (
                <>
                  <span className="menu-backdrop" onClick={() => setSavedMenuOpen(false)} />
                  <span className="picker-panel saved-menu">
                    <span className="menu-title">정렬</span>
                    {(
                      [
                        ["recent", "최근 사용순"],
                        ["oldest", "오래된 순"],
                        ["name", "이름순"],
                      ] as Array<[typeof savedSort, string]>
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        className={`menu-item ${savedSort === key ? "selected" : ""}`}
                        onClick={() => changeSavedSort(key)}
                      >
                        {label}
                      </button>
                    ))}
                    <span className="menu-divider" />
                    <button type="button" className="menu-item" onClick={() => changeSavedGrouped(!savedGrouped)}>
                      그룹: {savedGrouped ? "폴더별" : "플랫 목록"}
                    </button>
                  </span>
                </>
              ) : null}
            </span>
          </div>
          {showSaved ? (
            savedGrouped
              ? savedGroups.entries.map(({ cwd, infos }) => {
                  const collapsed = collapsedFolders.has(cwd);
                  const pinned = Boolean(projectPrefs[cwd]?.pinned);
                  const renaming = renamingCwd === cwd;
                  const commitRename = (): void => {
                    if (renamingCwd !== cwd) return;
                    updateProjectPref(cwd, { name: renameDraft.trim() || undefined });
                    setRenamingCwd(null);
                  };
                  return (
                    <div key={cwd} className="project-wrap">
                      <div className="project-header-wrap">
                      <div
                        className="section-label folder-group"
                        title={cwd}
                        onClick={() => {
                          if (renaming) return;
                          setProjectMenuCwd(null);
                          setCollapsedFolders((prev) => {
                            const next = new Set(prev);
                            if (next.has(cwd)) next.delete(cwd);
                            else next.add(cwd);
                            return next;
                          });
                        }}
                      >
                        <span className="folder-icon"><IconFolder open={!collapsed} /></span>
                        {renaming ? (
                          <input
                            className="project-rename-input"
                            autoFocus
                            value={renameDraft}
                            placeholder={cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onBlur={commitRename}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") commitRename();
                              if (e.key === "Escape") setRenamingCwd(null);
                            }}
                          />
                        ) : (
                          <span className="project-title">{displayName(cwd)}</span>
                        )}
                        {pinned && !renaming ? (
                          <span className="project-pin" title="맨 위로 고정됨">
                            <IconPin />
                          </span>
                        ) : null}
                        <span className="project-header-actions">
                          <button
                            type="button"
                            className="project-action-btn"
                            title="프로젝트 설정"
                            onClick={(e) => {
                              e.stopPropagation();
                              setProjectMenuCwd((prev) => (prev === cwd ? null : cwd));
                            }}
                          >
                            ⋮
                          </button>
                          <button
                            type="button"
                            className="project-action-btn"
                            title="이 프로젝트에서 새 세션"
                            onClick={(e) => {
                              e.stopPropagation();
                              void createInDir(cwd);
                            }}
                          >
                            +
                          </button>
                        </span>
                      </div>
                      {projectMenuCwd === cwd ? (
                        <>
                          <span className="menu-backdrop" onClick={() => setProjectMenuCwd(null)} />
                          <span className="picker-panel saved-menu project-menu">
                            <button
                              type="button"
                              className="menu-item"
                              onClick={() => {
                                setProjectMenuCwd(null);
                                setRenameDraft(projectPrefs[cwd]?.name ?? "");
                                setRenamingCwd(cwd);
                              }}
                            >
                              프로젝트 이름 설정
                            </button>
                            <button
                              type="button"
                              className={`menu-item ${pinned ? "selected" : ""}`}
                              onClick={() => updateProjectPref(cwd, { pinned: !pinned })}
                            >
                              {pinned ? "고정 해제" : "맨 위로 고정"}
                            </button>
                            <button
                              type="button"
                              className="menu-item"
                              onClick={() => {
                                setProjectMenuCwd(null);
                                void window.piGui.openInExplorer(cwd).then((result) => {
                                  if (!result.ok) setError(result.error ?? "폴더를 열 수 없습니다");
                                });
                              }}
                            >
                              파일 탐색기에서 열기
                            </button>
                            <span className="menu-divider" />
                            <button
                              type="button"
                              className="menu-item project-delete"
                              onClick={() => void deleteProject(cwd, infos)}
                            >
                              프로젝트 삭제…
                            </button>
                          </span>
                        </>
                      ) : null}
                      </div>
                      {collapsed ? null : infos.map((info) => renderSavedRow(info, cwd))}
                    </div>
                  );
                })
              : savedGroups.flat.map((info) => renderSavedRow(info))
          ) : null}
        </div>
        <nav className="sidebar-nav">
          <button onClick={() => setShowUpdates(true)}>
            <IconUpdate /> 업데이트 {updateCount > 0 ? <span className="nav-badge">{updateCount}</span> : null}
          </button>
          <button onClick={() => void openSkills()}>
            <IconSkill /> 스킬
          </button>
          <button onClick={() => void openMcp()}>
            <IconMcp /> MCP
          </button>
          <button onClick={() => openSettingsModal()}>
            <IconGear /> 설정
          </button>
        </nav>
      </aside>

      <div
        className="main"
        onDragOver={(event) => {
          event.preventDefault();
        }}
        onDrop={(event) => {
          event.preventDefault();
          const sessionPayload = event.dataTransfer.getData(SESSION_MIME);
          if (sessionPayload) {
            addSessionRef(sessionPayload);
            return;
          }
          void addFiles([...event.dataTransfer.files]);
        }}
      >
        <header className="topbar">
          {sidebarCollapsed ? (
            <button className="icon-btn" title="사이드바 펼치기" onClick={() => setSidebarCollapsed(false)}>
              ☰
            </button>
          ) : null}
          <span className="session-title" title={activeMeta?.cwd}>{activeMeta?.name ? `${activeMeta.name} · ${activeMeta.cwd}` : activeMeta?.cwd ?? ""}</span>
          <span className="topbar-controls">
            <ModelPicker
              models={models}
              value={activeMeta ? `${activeMeta.providerId}/${activeMeta.modelId}` : ""}
              disabled={!activeId}
              onChange={(value) => void changeModel(value)}
            />
            <ThinkingPicker
              value={(activeMeta?.thinking as ThinkingLevelOption) ?? "medium"}
              disabled={!activeId}
              onChange={(value) => void changeThinking(value)}
            />
            <button className="pill-btn" onClick={() => void doCompact()} disabled={!activeId || compacting || busy}>
              {compacting ? "압축 중…" : "컨텍스트 압축"}
            </button>
            <button className="pill-btn theme-btn" onClick={() => void toggleTheme()} title="테마 전환">
              {theme === "dark" ? <IconSun /> : <IconMoon />}
            </button>
          </span>
          <span className="status-line">
            {busy ? "실행 중… (Esc로 중단)" : activeId ? "연결됨" : "세션 없음"}
          </span>
          <button
            className="icon-btn term-toggle"
            title={showTerm ? "터미널 패널 접기" : "터미널 패널 펼치기"}
            onClick={() => setShowTerm(!showTerm)}
          >
            <IconTermPanel open={showTerm} />
          </button>
        </header>
        <div className="main-body">
        <div className="main-left">
        {extCustomLines !== null ? (
          <div className="ext-custom-backdrop">
            <div className="ext-custom-modal">
              <pre className="ext-custom-lines">{extCustomLines.join("\n")}</pre>
              <div className="ext-custom-hint">↑/↓ 이동 · Enter 선택 · Esc 취소</div>
            </div>
          </div>
        ) : null}
        {extUi !== null ? (
          <div className="modal-backdrop">
            <div className="modal ext-ui-modal">
              <div className="modal-title">{extUi.title}</div>
              {extUi.kind === "confirm" && extUi.message ? <div className="ext-ui-message">{extUi.message}</div> : null}
              {extUi.kind === "select" ? (
                <div className="ext-ui-options">
                  {(extUi.options ?? []).map((option) => (
                    <button key={option} type="button" onClick={() => answerExtUi(option)}>
                      {option}
                    </button>
                  ))}
                </div>
              ) : null}
              {extUi.kind === "input" || extUi.kind === "editor" ? (
                <textarea
                  autoFocus
                  className="ext-ui-input"
                  rows={extUi.kind === "editor" ? 10 : 2}
                  placeholder={extUi.placeholder ?? ""}
                  value={extUiValue}
                  onChange={(event) => setExtUiValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && (extUi.kind === "input" || event.ctrlKey || event.metaKey)) {
                      event.preventDefault();
                      event.stopPropagation();
                      answerExtUi(extUiValue);
                    }
                  }}
                />
              ) : null}
              <div className="modal-actions">
                <button type="button" onClick={() => answerExtUi(null)}>
                  취소
                </button>
                {extUi.kind === "editor" ? (
                  <button type="button" onClick={() => answerExtUi(extUiValue)}>
                    확인
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
        {error || notice ? (
          <div className={`error-toast ${error ? "toast-error" : "toast-info"}`} role="alert">
            <span className="error-toast-msg">{error ?? notice}</span>
            <button
              type="button"
              className="error-toast-close"
              title="닫기"
              onClick={() => {
                setError(null);
                setNotice(null);
              }}
            >
              <IconClose />
            </button>
          </div>
        ) : null}
        {trust?.required && !trust.trusted ? (
          <div className="trust-banner">
            <span>이 프로젝트({activeMeta?.cwd})는 권한 허용이 필요합니다 — 프로젝트 로컬 확장/스킬/MCP가 로드됩니다.</span>
            <button
              onClick={() => {
                if (activeMeta) {
                  void window.piGui.trustSet(activeMeta.cwd, true);
                  setTrust({ required: true, trusted: true });
                }
              }}
            >
              신뢰
            </button>
          </div>
        ) : null}
        <div className="chat-scroll" ref={listRef} onScroll={(e) => {
          const el = e.currentTarget;
          const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
          // Any real upward scroll disengages the glue. The old busy/400px
          // band kept re-pinning the view on every content-height change,
          // so small (trackpad) scrolls up during streaming never moved.
          // Content growth alone does not change scrollTop while pinned
          // (the glue sets it), so no busy special-case is needed.
          if (!scrollingToBottomRef.current) {
            stickBottomRef.current = distance <= 16;
          } else if (distance <= 0) {
            // Smooth scroll-to-bottom finished early; resume normal tracking.
            scrollingToBottomRef.current = false;
          }
          setShowScrollBottom(distance > 120);
        }}>
          <div className="chat-column">
            {messages.length === 0 && switching ? (
              <div className="skeleton" aria-hidden="true">
                {[
                  ["35%", "90%", "75%", "55%"],
                  ["25%", "60%", "95%", "70%"],
                  ["30%", "80%", "90%", "60%"],
                  ["28%", "85%", "65%", "78%"],
                ].map((widths, cardIndex) => (
                  <div key={cardIndex} className="skeleton-card">
                    <span className="skeleton-lines">
                      {widths.map((width, lineIndex) => (
                        <span key={lineIndex} className="skeleton-line" style={{ width }} />
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            ) : messages.length === 0 ? (
              <div className="empty-state">
                <div className="brand">Pi Studio</div>
                <p>무엇을 도와드릴까요? 파일을 드래그하거나 + 버튼으로 첨부할 수 있어요.</p>
              </div>
            ) : null}
            {turnGroups.length > 0 ? (
              <ChatGroupList
                groups={turnGroups}
                scrollRef={listRef}
                thinkingOpen={thinkingOverride ?? busy}
                toolsOpen={toolsOverride}
                busy={busy}
                openGroups={openGroups}
                setOpenGroups={setOpenGroups}
              />
            ) : null}
          </div>
        </div>
        <div className="composer-wrap">
          {queued.followUp.length > 0 || queued.steering.length > 0 ? (
            <div className="queue-panel">
              <div className="queue-head">
                <span className="queue-title">대기열</span>
                <span className="queue-count">{queued.steering.length + queued.followUp.length}</span>
                <span className="queue-hint">현재 실행이 끝난 뒤 순서대로 전송됩니다</span>
                <button
                  type="button"
                  className="queue-collapse"
                  title={queueCollapsed ? "펼치기" : "접기"}
                  onClick={() => setQueueCollapsed((value) => !value)}
                >
                  <IconChevron />
                </button>
              </div>
              {queueCollapsed
                ? null
                : [
                    ...queued.steering.map((text, index) => ({ text, kind: "steer" as const, index })),
                    ...queued.followUp.map((text, index) => ({ text, kind: "followUp" as const, index })),
                  ].map((row) => (
                    <div key={`${row.kind}-${row.index}`} className="queue-row">
                      <span className="queue-text" title={row.text}>
                        {row.text}
                      </span>
                      <span className="queue-actions">
                        <button
                          type="button"
                          title="지금 실행: 현재 작업 중단 후 이 메시지 바로 전송"
                          onClick={() => void queueAction(row.kind, row.index, "run")}
                        >
                          <IconArrowRight />
                        </button>
                        <button type="button" title="입력창으로 내려 수정" onClick={() => void queueAction(row.kind, row.index, "edit")}>
                          <IconPencil />
                        </button>
                        <button type="button" title="대기열에서 제거" onClick={() => void queueAction(row.kind, row.index, "remove")}>
                          <IconTrash />
                        </button>
                      </span>
                    </div>
                  ))}
            </div>
          ) : null}
          {attachments.length > 0 ? (
            <div className="attachments">
              {attachments.map((chip) => (
                <span key={chip.id} className="attachment-chip">
                  {chip.kind === "image" && chip.url ? (
                    <img src={chip.url} alt={chip.name} />
                  ) : chip.kind === "session" ? (
                    <span>🔗</span>
                  ) : (
                    <span>📄</span>
                  )}
                  <span>{chip.name}</span>
                  <button type="button" onClick={() => setAttachments((prev) => prev.filter((c) => c.id !== chip.id))}>
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          {showScrollBottom ? (
            <div className="scroll-bottom-row">
              <button
                type="button"
                title="맨 아래로"
                onClick={() => {
                  stickBottomRef.current = true;
                  scrollingToBottomRef.current = true;
                  const el = listRef.current;
                  if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
                  window.setTimeout(() => {
                    scrollingToBottomRef.current = false;
                    const el = listRef.current;
                    // Long smooth scrolls outlast the timer; only hide
                    // the button once the bottom is actually reached.
                    if (el && el.scrollHeight - el.scrollTop - el.clientHeight <= 120) {
                      setShowScrollBottom(false);
                    }
                  }, 700);
                }}
              >
                <IconDown />
              </button>
            </div>
          ) : null}
          {slashMatches.length > 0 ? (
            <div className="slash-menu">
              {slashMatches.map((cmd, index) => (
                <button
                  key={cmd.name}
                  type="button"
                  className={`slash-item ${index === slashIdx ? "active" : ""}`}
                  onMouseEnter={() => setSlashIdx(index)}
                  onClick={() => {
                    setInput(slashParse && slashParse.arg !== null ? `/${slashParse.cmd} ${cmd.name}` : `/${cmd.name} `);
                    setSlashIdx(0);
                  }}
                >
                  <span className="slash-name">{slashParse && slashParse.arg !== null ? cmd.name : `/${cmd.name}`}</span>
                  {cmd.source ? <span className="slash-source">{cmd.source}</span> : null}
                  {cmd.hint ? <span className="slash-hint">{cmd.hint}</span> : null}
                  <span className="slash-desc">{cmd.description}</span>
                </button>
              ))}
            </div>
          ) : null}
          <form
            className="composer-card"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <button type="button" className="attach-btn" title="파일 첨부" onClick={() => void pickFiles()}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
            <div className="composer-input">
            <textarea
              ref={composerRef}
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                autoGrowComposer();
              }}
              onPaste={(event) => {
                const items = [...event.clipboardData.items];
                for (const item of items) {
                  if (item.type.startsWith("image/")) {
                    const file = item.getAsFile();
                    if (file) void addImageFile(file);
                  }
                }
              }}
              onKeyDown={(event) => {
                if (slashMatches.length === 0) {
                  if (event.key === "ArrowUp") {
                    if (moveHistory(1)) {
                      event.preventDefault();
                      return;
                    }
                  } else if (event.key === "ArrowDown") {
                    if (getHistory(activeId).idx !== -1 && moveHistory(-1)) {
                      event.preventDefault();
                      return;
                    }
                  }
                }
                if (slashMatches.length > 0) {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setSlashIdx((i) => (i + 1) % slashMatches.length);
                    return;
                  }
                  if (event.key === "ArrowUp") {
                    event.preventDefault();
                    setSlashIdx((i) => (i - 1 + slashMatches.length) % slashMatches.length);
                    return;
                  }
                  if (event.key === "Tab" || event.key === "Enter") {
                    event.preventDefault();
                    const pick = slashMatches[Math.min(slashIdx, slashMatches.length - 1)];
                    setInput(slashParse && slashParse.arg !== null ? `/${slashParse.cmd} ${pick.name}` : `/${pick.name} `);
                    setSlashIdx(0);
                    return;
                  }
                }
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  // Ctrl+Enter steers into the running turn; plain Enter queues follow-up.
                  void send(event.ctrlKey);
                }
              }}
              rows={1}
              disabled={!activeId}
            />
            {input === "" ? (
              <span className="composer-placeholder">
                {activeId ? "Pi에게 메시지 보내기… ( / 로 명령어)" : "세션을 먼저 열어주세요"}
              </span>
            ) : null}
            </div>
            <button type="submit" className="send-btn" disabled={!activeId} title="전송 (Enter)">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 19V5M5 12l7-7 7 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            {busy ? (
              <button type="button" className="send-btn abort" title="중단 (Esc)" onClick={() => activeId && void window.piGui.abort(activeId)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <rect x="6" y="6" width="12" height="12" rx="2" />
                </svg>
              </button>
            ) : null}
          </form>
          <div className="context-line" title={stats ? `컨텍스트 ${stats.contextTokens ?? "?"} / ${stats.contextWindow ?? "?"} 토큰` : ""}>
            <span>
              {contextPercent !== null && stats?.contextWindow
                ? `컨텍스트 ${contextPercent.toFixed(1)}% / ${Math.round(stats.contextWindow / 1000)}k`
                : "컨텍스트 —"}
            </span>
            <span className="context-track">
              <span className="context-fill" style={{ width: `${Math.min(100, contextPercent ?? 0)}%` }} />
            </span>
          </div>
        </div>
        </div>
        <div
          className="term-resizer"
          title="드래그해서 너비 조절"
          onMouseDown={(event) => {
            // Suppress the native text selection that would otherwise start
            // on mousedown and drag across the chat while resizing.
            event.preventDefault();
            termDragRef.current = true;
            document.body.classList.add("term-resizing");
          }}
        />
        <div
          className={`term-panel ${showTerm ? "" : "collapsed"}`}
          style={{ width: termWidth, marginRight: showTerm ? 0 : -termWidth }}
        >
          <div className="term-tabs">
            <button className="icon-btn term-add" title="새 터미널 탭" onClick={() => openTermTab()}>
              +
            </button>
              {termTabs.map((tab) => (
                <span
                  key={tab.id}
                  className={`term-tab ${activeTermId === tab.id ? "active" : ""}`}
                  onClick={() => setActiveTermId(tab.id)}
                >
                  {tab.title}
                  <button type="button" title="닫기" onClick={(event) => { event.stopPropagation(); closeTermTab(tab.id); }}>
                    ×
                  </button>
                </span>
              ))}
            </div>
          {termTabs.map((tab) => (activeTermId === tab.id ? <TermPane key={tab.id} tab={tab} /> : null))}
        </div>
        </div>
      </div>

      {showUpdates ? (
        <div className="modal-backdrop" onClick={() => setShowUpdates(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-title">업데이트</div>
            {updateStatus ? (
              <div className="update-rows">
                <div className="update-row">
                  <span className="update-name">pi 자체</span>
                  <span className="update-versions">
                    {updateStatus.self.current}
                    {updateStatus.self.latest ? ` → ${updateStatus.self.latest}` : ""}
                    {updateStatus.self.updateAvailable ? " ✨" : ""}
                  </span>
                  {updateStatus.self.updateAvailable ? (
                    <button disabled={updating} onClick={() => void runUpdate(["--all"])}>
                      업데이트
                    </button>
                  ) : (
                    <span className="muted">최신</span>
                  )}
                </div>
                {updateStatus.packages.map((pkg) => (
                  <div key={pkg.source} className="update-row">
                    <span className="update-name" title={pkg.source}>
                      {pkg.name} <span className="muted">({pkg.kind})</span>
                    </span>
                    <span className="update-versions">
                      {pkg.installed ?? "?"}
                      {pkg.latest && pkg.latest !== pkg.installed ? ` → ${pkg.latest}` : ""}
                      {pkg.updateAvailable ? " ✨" : ""}
                    </span>
                    {pkg.updateAvailable ? (
                      <button disabled={updating} onClick={() => void runUpdate([pkg.source])}>
                        업데이트
                      </button>
                    ) : (
                      <span className="muted">{pkg.kind === "npm" ? "최신" : "확인 불가"}</span>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="muted">확인 중…</div>
            )}
            <div className="muted">pi 자체 업데이트는 <code>pi update --all</code>이 전역 pi 설치를 갱신합니다(selfUpdateCommand 자동 설정). exit 1로 실패하면 터미널에서 <code>pi update --all</code>을 직접 실행하세요.</div>
            {selfUpdated ? <div className="restart-note">자체 업데이트 완료 — 앱 재시작 시 내장 SDK도 갱신됩니다.</div> : null}
            <div className="update-actions">
              <button disabled={updating} onClick={() => void runUpdate(["--all"])}>
                전체 업데이트
              </button>
              <button disabled={updating} onClick={() => void runUpdate(["--models"])}>
                모델 카탈로그
              </button>
              <button className="ghost" onClick={() => void window.piGui.checkUpdates().then(setUpdateStatus)}>
                다시 확인
              </button>
            </div>
            {updateOutput ? <pre className="update-output">{updateOutput}</pre> : null}
            <div className="modal-actions">
              <button onClick={() => setShowUpdates(false)}>닫기</button>
            </div>
          </div>
        </div>
      ) : null}

      {showSkills ? (
        <div className="modal-backdrop" onClick={() => setShowSkills(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-title">스킬 관리 {activeId ? `(세션 ${activeId.slice(0, 8)})` : ""}</div>
            <div className="skill-install">
              <input
                placeholder="로컬 경로 / git URL / npm 패키지명"
                value={skillSpec}
                onChange={(e) => setSkillSpec(e.target.value)}
              />
              <button disabled={!activeId} onClick={() => void installSkill("local")}>
                로컬
              </button>
              <button disabled={!activeId} onClick={() => void installSkill("git")}>
                git
              </button>
              <button disabled={!activeId} onClick={() => void installSkill("npm")}>
                npm
              </button>
            </div>
            {skillError ? <div className="restart-note">{skillError}</div> : null}
            <div className="muted">
              {skillProfile === null ? "프로필 없음: 모든 글로벌 스킬 활성화" : `이 세션 활성화: ${skillProfile.length}개`}
            </div>
            <div className="update-rows">
              {skillRows.map((row) => {
                const enabled = skillProfile === null ? true : skillProfile.includes(row.name);
                return (
                  <div key={row.dir} className="update-row">
                    <label className="update-name">
                      <input
                        type="checkbox"
                        checked={enabled}
                        disabled={!activeId}
                        onChange={(e) => void toggleSkill(row.name, e.target.checked)}
                      />
                      {" "}
                      {row.name}
                    </label>
                    <span className="muted skill-desc" title={row.description}>
                      {row.description.slice(0, 60)}
                    </span>
                    <button onClick={() => void removeSkill(row.name)}>삭제</button>
                  </div>
                );
              })}
              {skillRows.length === 0 ? <div className="muted">글로벌 스킬 없음 — ~/.pi/agent/skills</div> : null}
            </div>
            <div className="modal-actions">
              <button onClick={() => setShowSkills(false)}>닫기</button>
            </div>
          </div>
        </div>
      ) : null}

      {showMcp ? (
        <div className="modal-backdrop" onClick={() => setShowMcp(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-title">MCP 서버</div>
            <div className="skill-install">
              <input placeholder="이름" value={mcpForm.name} onChange={(e) => setMcpForm({ ...mcpForm, name: e.target.value })} />
              <input placeholder="command" value={mcpForm.command} onChange={(e) => setMcpForm({ ...mcpForm, command: e.target.value })} />
              <input placeholder="args" value={mcpForm.args} onChange={(e) => setMcpForm({ ...mcpForm, args: e.target.value })} />
            </div>
            <div className="skill-install">
              <input placeholder="또는 url (http)" value={mcpForm.url} onChange={(e) => setMcpForm({ ...mcpForm, url: e.target.value })} style={{ flex: 1 }} />
              <select value={mcpForm.exposure} onChange={(e) => setMcpForm({ ...mcpForm, exposure: e.target.value })}>
                <option value="direct">direct</option>
                <option value="codemode">codemode</option>
                <option value="deferred">deferred</option>
                <option value="hidden">hidden</option>
              </select>
              <button onClick={() => void addMcpServer()}>추가</button>
              <button className="ghost" onClick={() => void refreshMcpStatus()}>상태 확인</button>
            </div>
            {mcpError ? <div className="restart-note">{mcpError}</div> : null}
            <div className="update-rows">
              {mcpRows.map((row) => (
                <div key={row.name} className="update-row">
                  <label className="update-name">
                    <input
                      type="checkbox"
                      checked={row.enabled}
                      onChange={(e) => {
                        void window.piGui.mcpSetEnabled(row.name, e.target.checked).then(() => void openMcp());
                      }}
                    />{' '}
                    {row.name} <span className="muted">({row.kind})</span>
                  </label>
                  <span className="muted skill-desc" title={row.command ?? row.url}>
                    {row.command ?? row.url}
                  </span>
                  {row.kind === "http" ? (
                    <button
                      onClick={() => {
                        void window.piGui.mcpLogin(row.name).then((r) => setMcpOutput(r.output));
                      }}
                    >
                      로그인
                    </button>
                  ) : null}
                  <button
                    onClick={() => {
                      void window.piGui.mcpRemove(row.name).then(() => void openMcp());
                    }}
                  >
                    삭제
                  </button>
                </div>
              ))}
              {mcpRows.length === 0 ? <div className="muted">서버 없음 — ~/.pi/agent/mcp.json</div> : null}
            </div>
            {mcpOutput ? <pre className="update-output">{mcpOutput}</pre> : null}
            <div className="modal-actions">
              <button onClick={() => setShowMcp(false)}>닫기</button>
            </div>
          </div>
        </div>
      ) : null}


      {showSettings ? (
        <div className="modal-backdrop" onClick={() => setShowSettings(false)}>
          <div className="modal fixed" onClick={(e) => e.stopPropagation()}>
            <div className="modal-scroll">
            <div className="modal-title">설정 (pi)</div>
            <div className="settings-form">
              <label>
                기본 프로바이더
                <SearchSelect
                  options={providerOptions}
                  value={settingsForm.defaultProvider}
                  onChange={(v) =>
                    // Drop a stale model that does not belong to the new provider,
                    // otherwise the saved defaultProvider/defaultModel pair is invalid
                    // and new sessions fall back to some other provider's model.
                    setSettingsForm((prev) => ({
                      ...prev,
                      defaultProvider: v,
                      defaultModel: v && !models.some((m) => m.providerId === v && m.modelId === prev.defaultModel) ? "" : prev.defaultModel,
                    }))
                  }
                  placeholder="프로바이더 선택…"
                />
              </label>
              <label>
                기본 모델
                <SearchSelect
                  options={modelOptionsForProvider}
                  value={settingsForm.defaultModel}
                  onChange={(v) => {
                    if (!settingsForm.defaultProvider && v.includes("/")) {
                      const slash = v.indexOf("/");
                      setSettingsForm({
                        ...settingsForm,
                        defaultProvider: v.slice(0, slash),
                        defaultModel: v.slice(slash + 1),
                      });
                    } else {
                      setSettingsForm({ ...settingsForm, defaultModel: v });
                    }
                  }}
                  placeholder="모델 선택…"
                />
              </label>
              <label>
                기본 thinking
                <select
                  value={settingsForm.defaultThinkingLevel}
                  onChange={(e) => setSettingsForm({ ...settingsForm, defaultThinkingLevel: e.target.value })}
                >
                  {THINKING_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Steering 모드 (steeringMode)
                <select
                  value={settingsForm.steeringMode}
                  onChange={(e) => setSettingsForm({ ...settingsForm, steeringMode: e.target.value })}
                >
                  <option value="all">all — 실행 중 보내는 모든 메시지 반영</option>
                  <option value="one-at-a-time">one-at-a-time — 하나씩 반영</option>
                </select>
              </label>
              <label>
                Follow-up 모드 (followUpMode)
                <select
                  value={settingsForm.followUpMode}
                  onChange={(e) => setSettingsForm({ ...settingsForm, followUpMode: e.target.value })}
                >
                  <option value="all">all</option>
                  <option value="one-at-a-time">one-at-a-time</option>
                </select>
              </label>
              <label>
                프로젝트 신뢰 (defaultProjectTrust)
                <select
                  value={settingsForm.defaultProjectTrust}
                  onChange={(e) => setSettingsForm({ ...settingsForm, defaultProjectTrust: e.target.value })}
                >
                  <option value="ask">ask — 매번 확인</option>
                  <option value="always">always — 항상 신뢰</option>
                  <option value="never">never — 항상 확인</option>
                </select>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={settingsForm.hideThinkingBlock}
                  onChange={(e) => setSettingsForm({ ...settingsForm, hideThinkingBlock: e.target.checked })}
                />{" "}
                thinking 블록 숨기기 (hideThinkingBlock)
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={settingsForm.enableSkillCommands}
                  onChange={(e) => setSettingsForm({ ...settingsForm, enableSkillCommands: e.target.checked })}
                />{" "}
                스킬 커맨드 /skill:name (enableSkillCommands)
              </label>
            </div>
            <div className="settings-section">
              <div className="settings-section-title">프로바이더 연결 (pi auth)</div>
              {providerRows.map((provider) => (
                <div key={provider.id} className="provider-row">
                  <span className="provider-name" title={provider.id}>
                    {provider.name}
                  </span>
                  <span className={`provider-status ${provider.connected ? "connected" : ""}`}>
                    {provider.connected ? `연결됨 (${provider.kind ?? ""})` : "미연결"}
                  </span>
                  <span className="provider-actions">
                    <button type="button" onClick={() => openTermTab(["auth", "login", provider.id], `로그인 ${provider.id}`)}>
                      브라우저 로그인
                    </button>
                    <button type="button" onClick={() => { setApiKeyProvider(provider.id); setApiKeyValue(""); }}>
                      API 키
                    </button>
                    {provider.connected ? (
                      <button type="button" onClick={() => void window.piGui.authLogout(provider.id).then(() => window.piGui.authProviders().then(setProviderRows))}>
                        로그아웃
                      </button>
                    ) : null}
                  </span>
                </div>
              ))}
              {apiKeyProvider ? (
                <div className="api-key-row">
                  <input
                    type="password"
                    placeholder={`${apiKeyProvider} API 키…`}
                    value={apiKeyValue}
                    onChange={(event) => setApiKeyValue(event.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void window.piGui.authSetApiKey(apiKeyProvider, apiKeyValue).then((result) => {
                        setNotice(result.ok ? `${apiKeyProvider} API 키 저장됨` : result.error ?? "API 키 저장 실패");
                        if (result.ok) {
                          setApiKeyProvider(null);
                          void window.piGui.authProviders().then(setProviderRows);
                        }
                      });
                    }}
                  >
                    저장
                  </button>
                  <button type="button" onClick={() => setApiKeyProvider(null)}>
                    취소
                  </button>
                </div>
              ) : null}
            </div>
            {settingsSaved ? <div className="restart-note">저장됨 — 새 세션부터 적용됩니다.</div> : null}
            <div className="modal-actions">
              <button
                onClick={() => {
                  void window.piGui
                    .settingsSet({
                      defaultProvider: settingsForm.defaultProvider,
                      defaultModel: settingsForm.defaultModel,
                      defaultThinkingLevel: settingsForm.defaultThinkingLevel,
                      hideThinkingBlock: settingsForm.hideThinkingBlock,
                      enableSkillCommands: settingsForm.enableSkillCommands,
                      steeringMode: settingsForm.steeringMode,
                      followUpMode: settingsForm.followUpMode,
                      defaultProjectTrust: settingsForm.defaultProjectTrust,
                    })
                    // selfUpdateCommand is written by UpdateService before
                    // each `pi update` (local pi-gui install, not global).
                    .then(() => setSettingsSaved(true));
                }}
              >
                저장
              </button>
            </div>
            </div>
          </div>
        </div>
      ) : null}

      {hoverInfo ? (
        <div
          className="session-tooltip"
          style={{
            left: Math.min(hoverInfo.x + 14, window.innerWidth - 290),
            top: Math.min(hoverInfo.y + 10, window.innerHeight - 110),
          }}
        >
          <div className="tooltip-title">{hoverInfo.title}</div>
          <div className="tooltip-meta">
            <span>📁</span> {hoverInfo.folder}
          </div>
          {hoverInfo.meta ? (
            <div className="tooltip-meta">
              <span>🕒</span> {hoverInfo.meta}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
