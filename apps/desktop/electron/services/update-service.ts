import { VERSION } from "@earendil-works/pi-coding-agent";
import type { PackageUpdateRow, UpdateStatus } from "@pi-studio/shared";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";

const REGISTRY = "https://registry.npmjs.org";

async function fetchLatestNpm(name: string): Promise<string | undefined> {
  try {
    const url = `${REGISTRY}/${name.replace(/^@/, "").replace("/", "%2F")}/latest`;
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return undefined;
    const json = (await response.json()) as { version?: string };
    return json.version;
  } catch {
    return undefined;
  }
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

  constructor(agentDir: string) {
    this.agentDir = agentDir;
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
        packages.push({ source, kind: "git", name: source, installed: undefined, latest: undefined, updateAvailable: false });
      } else {
        packages.push({ source, kind: "local", name: source, installed: undefined, latest: undefined, updateAvailable: false });
      }
    }

    const latestSelf = process.env.PI_GUI_FAKE_LATEST ?? (await fetchLatestNpm("@earendil-works/pi-coding-agent"));
    const self = {
      current: VERSION,
      latest: latestSelf,
      updateAvailable: Boolean(latestSelf && latestSelf !== VERSION),
    };

    return { self, packages, checkedAt: new Date().toISOString() };
  }

  /** Runs `pi update <targets>` in a child process and collects its output. */
  async run(targets: string[]): Promise<{ code: number | null; output: string }> {
    const args = ["update", ...targets];
    return new Promise((resolve) => {
      const child =
        process.platform === "win32"
          ? spawn("cmd.exe", ["/c", "pi", ...args], { windowsVerbatimArguments: false })
          : spawn("pi", args);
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
