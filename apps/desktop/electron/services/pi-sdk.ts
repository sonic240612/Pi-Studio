import type { AgentSession, ExtensionFactory, InlineExtension, SessionManager } from "@earendil-works/pi-coding-agent";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { UPDATE_TIMEOUTS_MS } from "../constants/limits.js";

export type PiSdk = typeof import("@earendil-works/pi-coding-agent");

const PKG_SEGMENTS = ["@earendil-works", "pi-coding-agent"] as const;
const BUILTIN_EXTENSION_SPECS = [
  { name: "mcp", relPath: "dist/extensions/mcp/index.js" },
  { name: "tool-search", relPath: "dist/extensions/tool-search/index.js" },
  { name: "codemode", relPath: "dist/extensions/codemode/index.js" },
] as const;

/**
 * Locate the pi installed globally by the user (npm/pnpm), as opposed to the
 * copy hoisted into pi-gui's own node_modules. Returns the package directory
 * (containing package.json and dist/index.js), or undefined when no global
 * install is detectable.
 */
export function findGlobalPiPackageDir(): string | undefined {
  const candidates: string[] = [];
  if (process.env.PI_SDK_DIR) candidates.push(process.env.PI_SDK_DIR);
  for (const tool of ["npm", "pnpm"]) {
    try {
      const result = spawnSync(process.platform === "win32" ? `${tool}.cmd` : tool, ["root", "-g"], {
        encoding: "utf8",
        timeout: UPDATE_TIMEOUTS_MS.SDK_TOOL_PROBE,
        windowsVerbatimArguments: false,
      });
      const root = result.status === 0 ? result.stdout.trim().split(/\r?\n/).pop()?.trim() : undefined;
      if (root) candidates.push(path.join(root, ...PKG_SEGMENTS));
    } catch {
      // tool not on PATH; fall through to well-known locations
    }
  }
  const home = os.homedir();
  candidates.push(
    path.join(home, "AppData", "Roaming", "npm", "node_modules", ...PKG_SEGMENTS),
    path.join(home, ".npm-global", "lib", "node_modules", ...PKG_SEGMENTS),
    path.join(home, ".local", "lib", "node_modules", ...PKG_SEGMENTS),
    path.join(home, ".pnpm-global", "5", "node_modules", ...PKG_SEGMENTS),
  );
  for (const root of ["/usr/local/lib/node_modules", "/usr/lib/node_modules", "/opt/homebrew/lib/node_modules"]) {
    candidates.push(path.join(root, ...PKG_SEGMENTS));
  }
  return candidates.find((dir) => existsSync(path.join(dir, "package.json")) && existsSync(path.join(dir, "dist", "index.js")));
}

/**
 * Absolute path of the global pi CLI shim.
 */
export function findGlobalPiBin(): string | undefined {
  const pkgDir = findGlobalPiPackageDir();
  if (!pkgDir) return undefined;
  const root = path.dirname(path.dirname(pkgDir));
  const prefix = path.dirname(root);
  const names = process.platform === "win32" ? ["pi.cmd", "pi.exe", "pi"] : ["pi"];
  for (const dir of [prefix, path.join(prefix, "bin"), path.join(prefix, ".bin"), path.join(root, ".bin")]) {
    for (const name of names) {
      const bin = path.join(dir, name);
      if (existsSync(bin)) return bin;
    }
  }
  return undefined;
}

let cachedSdk: Promise<PiSdk> | null = null;

/**
 * Load the pi SDK from the user's global install, falling back to the copy
 * bundled with pi-studio when no global install is found. Cached after first use.
 */
export function loadPiSdk(): Promise<PiSdk> {
  if (!cachedSdk) {
    cachedSdk = (async (): Promise<PiSdk> => {
      const globalDir = findGlobalPiPackageDir();
      if (globalDir) {
        try {
          const mod = (await import(pathToFileURL(path.join(globalDir, "dist", "index.js")).href)) as PiSdk;
          console.log(`[pi-studio] using global pi SDK at ${globalDir} (version ${mod.VERSION})`);
          return mod;
        } catch (err) {
          console.warn(`[pi-studio] global pi SDK at ${globalDir} failed to load, using bundled copy:`, err);
        }
      }
      return import("@earendil-works/pi-coding-agent");
    })();
  }
  return cachedSdk;
}

let cachedBuiltins: Promise<InlineExtension[]> | null = null;

/** Loads built-in extension factories (mcp, tool-search, codemode) from the active SDK package. */
export function loadBuiltinExtensions(): Promise<InlineExtension[]> {
  if (!cachedBuiltins) {
    cachedBuiltins = (async () => {
      const pkgDir = (await loadPiSdk()).getPackageDir();
      const loaded = await Promise.all(
        BUILTIN_EXTENSION_SPECS.map(async (spec) => {
          const mod = (await import(pathToFileURL(path.join(pkgDir, spec.relPath)).href)) as {
            default: ExtensionFactory;
          };
          return { name: spec.name, factory: mod.default, builtin: true } as InlineExtension;
        }),
      );
      return loaded;
    })();
  }
  return cachedBuiltins;
}

/**
 * SDK adapter workaround: a fresh SessionManager only assigns the session file path
 * and defers writing the header until the first entry is appended. Flush immediately
 * so the new session appears in the saved list, and mark `flushed = true` so subsequent
 * appends don't fail with EEXIST.
 */
export function flushNewSessionHeader(manager: SessionManager): void {
  const internal = manager as unknown as {
    sessionFile?: string;
    _rewriteFile?: () => void;
    flushed?: boolean;
  };
  if (internal.sessionFile && !existsSync(internal.sessionFile) && typeof internal._rewriteFile === "function") {
    internal._rewriteFile();
    internal.flushed = true;
  }
}

/**
 * SDK adapter workaround: refresh an AgentSession's finalized context after
 * reloading entries from disk (used by external TUI sync).
 */
export function refreshFinalizedContext(session: AgentSession): void {
  const internal = session as unknown as { _refreshFinalizedContext?: () => void };
  internal._refreshFinalizedContext?.();
}
