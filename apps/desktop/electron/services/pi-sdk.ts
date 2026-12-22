import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export type PiSdk = typeof import("@earendil-works/pi-coding-agent");

const PKG_SEGMENTS = ["@earendil-works", "pi-coding-agent"];

/**
 * Locate the pi installed globally by the user (npm/pnpm), as opposed to the
 * copy hoisted into pi-gui's own node_modules. Returns the package directory
 * (containing package.json and dist/index.js), or undefined when no global
 * install is detectable.
 */
export function findGlobalPiPackageDir(): string | undefined {
  const candidates: string[] = [];
  if (process.env.PI_SDK_DIR) candidates.push(process.env.PI_SDK_DIR);
  // `npm root -g` / `pnpm root -g` report the global node_modules root.
  for (const tool of ["npm", "pnpm"]) {
    try {
      const result = spawnSync(process.platform === "win32" ? `${tool}.cmd` : tool, ["root", "-g"], {
        encoding: "utf8",
        timeout: 10_000,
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
    path.join(home, "AppData", "Roaming", "npm", "node_modules", ...PKG_SEGMENTS), // Windows npm -g
    path.join(home, ".npm-global", "lib", "node_modules", ...PKG_SEGMENTS), // NPM_CONFIG_PREFIX
    path.join(home, ".local", "lib", "node_modules", ...PKG_SEGMENTS), // ~/.local prefix
    path.join(home, ".pnpm-global", "5", "node_modules", ...PKG_SEGMENTS), // pnpm legacy global
  );
  for (const root of ["/usr/local/lib/node_modules", "/usr/lib/node_modules", "/opt/homebrew/lib/node_modules"]) {
    candidates.push(path.join(root, ...PKG_SEGMENTS));
  }
  return candidates.find((dir) => existsSync(path.join(dir, "package.json")) && existsSync(path.join(dir, "dist", "index.js")));
}

/**
 * Absolute path of the global pi CLI shim. npm -g puts it in `<prefix>/bin`
 * (Windows: `<prefix>/pi.cmd` next to the global node_modules), not in
 * `<root>/.bin`, so check both shapes.
 */
export function findGlobalPiBin(): string | undefined {
  const pkgDir = findGlobalPiPackageDir();
  if (!pkgDir) return undefined;
  const root = path.dirname(path.dirname(pkgDir)); // global node_modules
  const prefix = path.dirname(root); // e.g. C:\Users\..\AppData\Roaming\npm or /usr/local
  const names = process.platform === "win32" ? ["pi.cmd", "pi.exe", "pi"] : ["pi"];
  // Windows npm -g places the shim directly in the prefix (Roaming\npm\pi.cmd).
  for (const dir of [prefix, path.join(prefix, "bin"), path.join(prefix, ".bin"), path.join(root, ".bin")]) {
    for (const name of names) {
      const bin = path.join(dir, name);
      if (existsSync(bin)) return bin;
    }
  }
  return undefined;
}

let cached: Promise<PiSdk> | null = null;

/**
 * Load the pi SDK from the user's global install, falling back to the copy
 * bundled with pi-gui when no global install is found. Cached after first use.
 */
export function loadPiSdk(): Promise<PiSdk> {
  if (!cached) {
    cached = (async (): Promise<PiSdk> => {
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
  return cached;
}
