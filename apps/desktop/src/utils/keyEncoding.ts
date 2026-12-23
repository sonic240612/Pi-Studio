const SPECIAL_KEY_SEQUENCES: Readonly<Record<string, string>> = {
  ArrowUp: "\x1b[A",
  ArrowDown: "\x1b[B",
  ArrowRight: "\x1b[C",
  ArrowLeft: "\x1b[D",
  Enter: "\r",
  Escape: "\x1b",
  Tab: "\t",
  Backspace: "\x7f",
  Delete: "\x1b[3~",
  PageUp: "\x1b[5~",
  PageDown: "\x1b[6~",
  Home: "\x1b[H",
  End: "\x1b[F",
  " ": " ",
};

/**
 * Convert a DOM KeyboardEvent into raw terminal input escape sequences
 * expected by pi-tui components (matchesKey-compatible).
 */
export function keyDataFromEvent(event: KeyboardEvent): string {
  if (event.shiftKey && event.key === "Tab") return "\x1b[Z";
  const mapped = SPECIAL_KEY_SEQUENCES[event.key];
  if (mapped !== undefined) return mapped;
  if (event.ctrlKey && event.key.length === 1) {
    return String.fromCharCode(event.key.toUpperCase().charCodeAt(0) - 64);
  }
  return event.key;
}
