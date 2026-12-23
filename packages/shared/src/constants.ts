import type { ThinkingLevelOption } from "./types.js";

export const THINKING_LEVELS: readonly ThinkingLevelOption[] = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

export const IMAGE_MIME_BY_EXT: Readonly<Record<string, string>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
};

export const IMAGE_EXTENSIONS: ReadonlySet<string> = new Set(Object.keys(IMAGE_MIME_BY_EXT));

export const DEFAULT_BINARY_MIME = "application/octet-stream";

/** Cap attachment file size (10 MiB) so a huge file cannot exhaust renderer memory via base64. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export const SYNC_PROTOCOL = {
  MARKER_TYPE: "pi-studio-sync",
  GUI_USER_TYPE: "pi-studio-gui-user",
  GUI_ASSISTANT_TYPE: "pi-studio-gui-assistant",
  MARKER_CONTENT: "sync",
} as const;

export const PTY_DEFAULTS = {
  TERM_NAME: "xterm-256color",
  DEFAULT_COLS: 100,
  DEFAULT_ROWS: 30,
  RESIZE_FALLBACK_COLS: 80,
  RESIZE_FALLBACK_ROWS: 24,
} as const;
