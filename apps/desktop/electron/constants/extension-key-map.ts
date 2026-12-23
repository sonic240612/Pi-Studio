export const EXT_TUI_DEFAULTS = {
  RENDER_WIDTH: 100,
  TERMINAL_COLUMNS: 100,
  TERMINAL_ROWS: 30,
  ANSI_ESCAPE_REGEX: /\x1b\[[0-9;]*m/g,
} as const;

export const EXT_KEY_ACTION_MAP: Readonly<Record<string, string>> = {
  up: "up",
  down: "down",
  left: "left",
  right: "right",
  confirm: "enter",
  submit: "enter",
  selectConfirm: "enter",
  cancel: "escape",
  home: "home",
  end: "end",
  backspace: "backspace",
  delete: "delete",
  tab: "tab",
  space: "space",
};

export const EXT_KEY_HINT_MAP: Readonly<Record<string, string>> = {
  confirm: "Enter",
  cancel: "Esc",
  up: "↑",
  down: "↓",
  submit: "Enter",
};
