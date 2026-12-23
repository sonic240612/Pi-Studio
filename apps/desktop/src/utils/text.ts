import { IMAGE_EXTENSIONS } from "@pi-studio/shared";

const SIMPLE_JSON_ESCAPES: Readonly<Record<string, string>> = {
  n: "\n",
  t: "\t",
  r: "\r",
  b: "\b",
  f: "\f",
  '"': '"',
  "\\": "\\",
  "/": "/",
};

/**
 * Decode complete JSON escape sequences progressively so streamed tool args
 * (which arrive as \uXXXX-encoded JSON fragments) show readable text mid-stream.
 */
export function decodeLive(raw: string): string {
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
        out += `\\u${hex}`;
        i += 1 + hex.length;
      }
      continue;
    }
    if (SIMPLE_JSON_ESCAPES[next]) {
      out += SIMPLE_JSON_ESCAPES[next];
      i += 1;
      continue;
    }
    out += `\\${next}`;
    i += 1;
  }
  return out;
}

/** Extract the "path" argument from tool args (raw JSON, possibly still streaming). */
export function extractToolPath(args: string): string | null {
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

export function isImageFile(name: string, type: string): boolean {
  if (type.startsWith("image/")) return true;
  const lower = name.toLowerCase();
  for (const ext of IMAGE_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

export function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
