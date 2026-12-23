export const SESSION_MIME = "application/x-pi-session";

export const TIME_MS = {
  SECOND: 1_000,
  MINUTE: 60_000,
  HOUR: 3_600_000,
  DAY: 86_400_000,
} as const;

export const PICKER_LIMITS = {
  MODEL_MAX_ITEMS: 300,
  SEARCH_SELECT_MAX_ITEMS: 200,
} as const;

export const CHAT_VIRTUALIZATION = {
  OVERSCAN_PX: 600,
  HYSTERESIS_GROUPS: 6,
  FALLBACK_ROW_HEIGHT_PX: 120,
  TOOL_RESULT_MAX_CHARS: 4_000,
} as const;

export const TERMINAL_UI_DEFAULTS = {
  FONT_SIZE: 12.5,
  FONT_FAMILY: "Consolas, monospace",
  SCROLLBACK: 4_000,
  MIN_ROWS_FOR_SLACK: 2,
} as const;
