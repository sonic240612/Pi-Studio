import type { PackageUpdateRow, UpdateStatus } from "@pi-studio/shared";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { NPM_REGISTRY_URL, PI_CODING_AGENT_PACKAGE, UPDATE_TIMEOUTS_MS } from "../constants/limits.js";
import { agentSettingsPath } from "../constants/paths.js";
import { runCommand } from "../utils/exec.js";
import { readJsonFile, writeJsonFile } from "../utils/json-store.js";
import { findGlobalPiBin, findGlobalPiPackageDir, loadPiSdk } from "./pi-sdk.js";

async function fetchLatestNpm(name: string): Promise<string | undefined> {
  try {
    const url = `${NPM_REGISTRY_URL}/${name}/latest`;
    const response = await fetch(url, { signal: AbortSignal.timeout(UPDATE_TIMEOUTS_MS.NPM_REGISTRY_FETCH) });
    if (!response.ok) return undefined;
    const json = (await response.json()) as { version?: string };
    return json.version;
  } catch {
    return undefined;
  }
}

async function execGit(cwd: string, args: string[]): Promise<string> {
  const { output } = await runCommand("git", args, {
    cwd,
    timeoutMs: UPDATE_TIMEOUTS_MS.GIT_COMMAND,
    captureStderr: false,
  });
  return output.trim();
}

function gitDirFor(agentDir: string, source: string): string | null {
  let url = source.startsWith("git:") ? source.slice(4) : source;
  url = url.replace(/^(?:https?:\/\/|ssh:\/\/)?/, "").replace(/\.git\/?$/, "");
  if (!url.includes("/")) return null;
  return path.join(agentDir, "git", ...url.split("/"));
}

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
  const at = spec.indexOf("@", spec.startsWith("@") ? 1 : 0);
  if (at === -1) return { name: spec };
  return { name: spec.slice(0, at), pinned: spec.slice(at + 1) };
}

/**
 * Checks pi self + installed packages for updates and delegates actual
 * updating to the global `pi update` CLI via a child process.
 */
export class UpdateService {
  private readonly agentDir: string;
  private readonly appRoot: string | undefined;

  constructor(agentDir: string, appRoot?: string) {
    this.agentDir = agentDir;
    try {
      const pkg = JSON.parse(readFileSync(path.join(appRoot ?? "", "package.json"), "utf8")) as { name?: string };
      this.appRoot = pkg.name === "pi-studio" ? appRoot : undefined;
    } catch {
      this.appRoot = undefined;
    }
  }

  private async ensureSelfUpdateCommand(): Promise<void> {
    const file = agentSettingsPath(this.agentDir);
    const current = await readJsonFile<Record<string, unknown>>(file, {});
    const command = findGlobalPiPackageDir()
      ? ["npm", "install", "-g", "--ignore-scripts", "--min-release-age=0", "{installSpec}"]
      : this.appRoot
        ? ["npm", "install", "--prefix", this.appRoot, "--ignore-scripts", "--min-release-age=0", "--no-save", "{installSpec}"]
        : ["npm", "install", "-g", "--ignore-scripts", "--min-release-age=0", "{installSpec}"];
    if (JSON.stringify(current.selfUpdateCommand) === JSON.stringify(command)) return;
    await writeJsonFile(file, { ...current, selfUpdateCommand: command });
  }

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
    const settings = await readJsonFile<{ packages?: unknown[] }>(agentSettingsPath(this.agentDir), {});
    const sourceList = settings.packages ?? [];

    for (const entry of sourceList) {
      const source = typeof entry === "string" ? entry : (entry as { source?: string }).source ?? "";
      if (!source) continue;
      if (source.startsWith("npm:")) {
        const { name, pinned } = splitNpmSpec(source.slice(4));
        const pkg = await readJsonFile<{ version?: string }>(
          path.join(this.agentDir, "npm", "node_modules", name, "package.json"),
          {},
        );
        const installed = pkg.version;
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
        packages.push({
          source,
          kind: "local",
          name: source,
          installed: undefined,
          latest: undefined,
          updateAvailable: false,
        });
      }
    }

    const VERSION = (await loadPiSdk()).VERSION;
    const latestSelf = process.env.PI_GUI_FAKE_LATEST ?? (await fetchLatestNpm(PI_CODING_AGENT_PACKAGE));
    console.log(
      `[pi-studio] pi self: current=${VERSION} latest=${latestSelf ?? "?"} updateAvailable=${Boolean(latestSelf && latestSelf !== VERSION)}`,
    );
    const self = {
      current: VERSION,
      latest: latestSelf,
      updateAvailable: Boolean(latestSelf && latestSelf !== VERSION),
    };

    return { self, packages, checkedAt: new Date().toISOString() };
  }

  async run(targets: string[]): Promise<{ code: number | null; output: string }> {
    await this.ensureSelfUpdateCommand();
    return runCommand(this.piBin(), ["update", ...targets], {
      timeoutMs: UPDATE_TIMEOUTS_MS.PI_UPDATE_CLI,
    });
  }
}
