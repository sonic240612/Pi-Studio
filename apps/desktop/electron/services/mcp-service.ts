import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export interface McpServerRow {
  name: string;
  kind: "stdio" | "http";
  command?: string;
  url?: string;
  enabled: boolean;
}

export interface McpAddSpec {
  command?: string;
  args?: string[];
  url?: string;
  exposure?: "codemode" | "direct" | "deferred" | "hidden";
  description?: string;
}

interface McpFile {
  mcpServers?: Record<string, Record<string, unknown>>;
}

/**
 * Manages MCP servers in pi's config files (~/.pi/agent/mcp.json user-level,
 * <cwd>/.pi/mcp.json project-level) and delegates status/login to the pi CLI.
 */
export class McpService {
  private userPath = path.join(getAgentDir(), "mcp.json");

  private async readUser(): Promise<McpFile> {
    try {
      return JSON.parse(await readFile(this.userPath, "utf8")) as McpFile;
    } catch {
      return {};
    }
  }

  private async writeUser(file: McpFile): Promise<void> {
    await mkdir(path.dirname(this.userPath), { recursive: true });
    await writeFile(this.userPath, `${JSON.stringify(file, null, 2)}\n`);
  }

  async list(): Promise<McpServerRow[]> {
    const file = await this.readUser();
    return Object.entries(file.mcpServers ?? {}).map(([name, config]) => ({
      name,
      kind: config.url ? "http" : "stdio",
      command: typeof config.command === "string" ? config.command : undefined,
      url: typeof config.url === "string" ? config.url : undefined,
      enabled: config.enabled !== false,
    }));
  }

  async add(name: string, spec: McpAddSpec): Promise<{ ok: boolean; error?: string }> {
    if (!/^[A-Za-z0-9_-]+$/.test(name)) return { ok: false, error: "서버 이름은 문자/숫자/_/- 만 가능" };
    const file = await this.readUser();
    file.mcpServers = file.mcpServers ?? {};
    if (file.mcpServers[name]) return { ok: false, error: `이미 존재하는 서버: ${name}` };
    const entry: Record<string, unknown> = {};
    if (spec.command) {
      entry.command = spec.command;
      if (spec.args?.length) entry.args = spec.args;
    } else if (spec.url) {
      entry.url = spec.url;
    } else {
      return { ok: false, error: "command 또는 url 필요" };
    }
    if (spec.exposure) entry.exposure = spec.exposure;
    if (spec.description) entry.description = spec.description;
    file.mcpServers[name] = entry;
    await this.writeUser(file);
    return { ok: true };
  }

  async remove(name: string): Promise<{ ok: boolean; error?: string }> {
    const file = await this.readUser();
    if (!file.mcpServers?.[name]) return { ok: false, error: `서버 없음: ${name}` };
    delete file.mcpServers[name];
    await this.writeUser(file);
    return { ok: true };
  }

  async setEnabled(name: string, enabled: boolean): Promise<{ ok: boolean; error?: string }> {
    const file = await this.readUser();
    const entry = file.mcpServers?.[name];
    if (!entry) return { ok: false, error: `서버 없음: ${name}` };
    if (enabled) delete entry.enabled;
    else entry.enabled = false;
    await this.writeUser(file);
    return { ok: true };
  }

  private runCli(args: string[]): Promise<{ code: number | null; output: string }> {
    return new Promise((resolve) => {
      const child =
        process.platform === "win32"
          ? spawn("cmd.exe", ["/c", "pi", ...args], { stdio: "pipe" })
          : spawn("pi", args, { stdio: "pipe" });
      let output = "";
      child.stdout?.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });
      child.on("close", (code) => resolve({ code, output }));
      child.on("error", (err) => resolve({ code: -1, output: `${output}\nspawn error: ${String(err)}` }));
    });
  }

  /** `pi mcp list` connects to every enabled server and prints state/tools/errors. */
  async status(): Promise<{ code: number | null; output: string }> {
    return this.runCli(["mcp", "list"]);
  }

  async login(name: string): Promise<{ code: number | null; output: string }> {
    return this.runCli(["mcp", "login", name]);
  }

  async logout(name: string): Promise<{ code: number | null; output: string }> {
    return this.runCli(["mcp", "logout", name]);
  }
}
