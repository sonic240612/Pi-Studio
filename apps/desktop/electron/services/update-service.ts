import type { PackageUpdateRow, UpdateStatus } from "@pi-studio/shared";
import { findGlobalPiBin, findGlobalPiPackageDir, loadPiSdk } from "./pi-sdk.js";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const REGISTRY = "https://registry.npmjs.org";

async function fetchLatestNpm(name: string): Promise<string | undefined> {
  try {
    // Scoped names must keep the `@` and the `/`: encoding the slash returns 405.
    const url = `${REGISTRY}/${name}/latest`;
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return undefined;
    const json = (await response.json()) as { version?: string };
    return json.version;
  } catch {
    return undefined;
  }
}

/** Run a git command inside a clone and return trimmed stdout. */
function execGit(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    const child =
      process.platform === "win32"
        ? spawn("cmd.exe", ["/c", "git", ...args], { cwd, windowsVerbatimArguments: false })
        : spawn("git", args, { cwd });
    let output = "";
    const timer = setTimeout(() => child.kill(), 30000);
    child.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    child.on("close", () => {
      clearTimeout(timer);
      resolve(output.trim());
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve("");
    });
  });
}

/** Map a git source (git:github.com/user/repo or https://…/repo) to its clone dir. */
function gitDirFor(agentDir: string, source: string): string | null {
  let url = source.startsWith("git:") ? source.slice(4) : source;
  url = url.replace(/^(?:https?:\/\/|ssh:\/\/)?/, "").replace(/\.git\/?$/, "");
  if (!url.includes("/")) return null;
  return path.join(agentDir, "git", ...url.split("/"));
}

/** Compare a git clone against its upstream: commits behind count drives updateAvailable. */
async function checkGitUpdate(
  agentDir: string,
  source: string,
): Promise<{ installed?: string; latest?: string; updateAvailable: boolean }> {
  const dir = gitDirFor(agentDir, source);
  if (!dir || !existsSync(path.join(dir, ".git"))) return { updateAvailable: false };
  await execGit(dir, ["fetch", "--quiet"]);
  const head = await execGit(dir, ["rev-parse", "--short", "HEAD"]);
  const upstream = await execGit(dir, ["rev-parse", "--short", "@{u}"]);
  const behind = upstream ? await execGit(dir, ["rev-list", "--count", "HEAD..@{u}"]) : "";
  return {
    installed: head || undefined,
    latest: upstream || undefined,
    updateAvailable: Boolean(behind) && behind !== "0",
  };
}

function splitNpmSpec(spec: string): { name: string; pinned?: string } {
  // Scoped names start with @; version pin is the last @ before the end (not at index 0).
  const at = spec.indexOf("@", spec.startsWith("@") ? 1 : 0);
  if (at === -1) return { name: spec };
  return { name: spec.slice(0, at), pinned: spec.slice(at + 1) };
}

/**
 * Checks pi self + installed packages for updates and delegates actual
 * updating to the global `pi update` CLI via a child process.
 */
export class UpdateService {
  private agentDir: string;
  private appRoot: string | undefined;

  constructor(agentDir: string, appRoot?: string) {
    this.agentDir = agentDir;
    // The pi-gui checkout whose node_modules hoists @earendil-works/pi-coding-agent
    // (and whose .bin/pi the GUI spawns). Only trust it if it is really the
    // pi-studio root; otherwise fall back to a global npm install.
    try {
      const pkg = JSON.parse(readFileSync(path.join(appRoot ?? "", "package.json"), "utf8")) as { name?: string };
      this.appRoot = pkg.name === "pi-studio" ? appRoot : undefined;
    } catch {
      this.appRoot = undefined;
    }
  }

  /**
   * The GUI runs the user's global pi, so `pi update --all` should update that
   * global install. Pin an explicit selfUpdateCommand so the self-update does
   * not depend on install-method detection: a global `npm install -g` when a
   * global pi exists, else into pi-gui's own node_modules. Written once; an
   * explicit user setting wins.
   */
  private async ensureSelfUpdateCommand(): Promise<void> {
    const file = path.join(this.agentDir, "settings.json");
    let current: Record<string, unknown> = {};
    try {
      current = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
    } catch {
      current = {};
    }
    // Normalize every time: a stale --prefix (local) command left by an
    // older build must not keep updating pi-gui's copy instead of global pi.
    const command = findGlobalPiPackageDir()
      ? ["npm", "install", "-g", "--ignore-scripts", "--min-release-age=0", "{installSpec}"]
      : this.appRoot
        ? ["npm", "install", "--prefix", this.appRoot, "--ignore-scripts", "--min-release-age=0", "--no-save", "{installSpec}"]
        : ["npm", "install", "-g", "--ignore-scripts", "--min-release-age=0", "{installSpec}"];
    if (JSON.stringify(current.selfUpdateCommand) === JSON.stringify(command)) return;
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify({ ...current, selfUpdateCommand: command }, null, 2));
  }

  /** Prefer the user's global pi CLI; fall back to pi-gui's bundled .bin/pi. */
  private piBin(): string {
    const globalBin = findGlobalPiBin();
    if (globalBin) return globalBin;
    if (this.appRoot) {
      const bin = path.join(this.appRoot, "node_modules", ".bin", process.platform === "win32" ? "pi.cmd" : "pi");
      if (existsSync(bin)) return bin;
    }
    return "pi";
  }

  async check(): Promise<UpdateStatus> {
    const packages: PackageUpdateRow[] = [];
    let sourceList: unknown[] = [];
    try {
      const settings = JSON.parse(await readFile(path.join(this.agentDir, "settings.json"), "utf8")) as {
        packages?: unknown[];
      };
      sourceList = settings.packages ?? [];
    } catch {
      sourceList = [];
    }

    for (const entry of sourceList) {
      const source = typeof entry === "string" ? entry : (entry as { source?: string }).source ?? "";
      if (!source) continue;
      if (source.startsWith("npm:")) {
        const { name, pinned } = splitNpmSpec(source.slice(4));
        let installed: string | undefined;
        try {
          const pkg = JSON.parse(
            await readFile(path.join(this.agentDir, "npm", "node_modules", name, "package.json"), "utf8"),
          ) as { version?: string };
          installed = pkg.version;
        } catch {
          installed = undefined;
        }
        const latest = pinned ? pinned : await fetchLatestNpm(name);
        packages.push({
          source,
          kind: "npm",
          name,
          installed,
          latest,
          updateAvailable: Boolean(latest && installed && latest !== installed),
        });
      } else if (source.startsWith("git:") || source.startsWith("http")) {
        const url = source.startsWith("git:") ? source.slice(4) : source;
        const git = await checkGitUpdate(this.agentDir, source);
        packages.push({ source, kind: "git", name: url, ...git });
      } else {
        packages.push({ source, kind: "local", name: source, installed: undefined, latest: undefined, updateAvailable: false });
      }
    }

    const VERSION = (await loadPiSdk()).VERSION;
    const latestSelf = process.env.PI_GUI_FAKE_LATEST ?? (await fetchLatestNpm("@earendil-works/pi-coding-agent"));
    console.log(`[pi-studio] pi self: current=${VERSION} latest=${latestSelf ?? "?"} updateAvailable=${Boolean(latestSelf && latestSelf !== VERSION)}`);
    const self = {
      current: VERSION,
      latest: latestSelf,
      updateAvailable: Boolean(latestSelf && latestSelf !== VERSION),
    };

    return { self, packages, checkedAt: new Date().toISOString() };
  }

  /** Runs `pi update <targets>` in a child process and collects its output. */
  async run(targets: string[]): Promise<{ code: number | null; output: string }> {
    await this.ensureSelfUpdateCommand();
    const args = ["update", ...targets];
    return new Promise((resolve) => {
      const child =
        process.platform === "win32"
          ? spawn("cmd.exe", ["/c", this.piBin(), ...args], { windowsVerbatimArguments: false })
          : spawn(this.piBin(), args);
      let output = "";
      const timer = setTimeout(() => child.kill(), 300000);
      child.stdout.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });
      child.stderr.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        resolve({ code, output });
      });
      child.on("error", (err) => {
        clearTimeout(timer);
        resolve({ code: -1, output: `${output}\nspawn error: ${String(err)}` });
      });
    });
  }
}
