export interface Segment {
  type: "text" | "thinking";
  text: string;
}

export interface Msg {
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

export interface TurnGroup {
  head: Msg | null;
  items: Msg[];
}

export interface AttachmentChip {
  id: string;
  kind: "image" | "file" | "session";
  name: string;
  data?: string;
  mimeType?: string;
  path?: string;
  url?: string;
  meta?: string;
}

export interface TermTabState {
  id: string;
  title: string;
  cwd: string;
  sessionPath?: string;
  /** Raw pi CLI args override (e.g. auth login flows). */
  command?: string[];
}

export interface DiffRow {
  type: "del" | "add" | "ctx";
  text: string;
}

export type SavedSortMode = "recent" | "oldest" | "name";
