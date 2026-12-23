import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { McpAddSpec, McpCliResult, McpServerRow, PromptResult } from "@pi-studio/shared";
import { agentMcpPath } from "../constants/paths.js";
import { runCommand } from "../utils/exec.js";
import { readJsonFile, writeJsonFile } from "../utils/json-store.js";

const SERVER_NAME_PATTERN = /^[A-Za-z0-9_-]+$/;

interface McpFile {
  mcpServers?: Record<string, Record<string, unknown>>;
}

/**
 * Manages MCP servers in pi's config files (~/.pi/agent/mcp.json user-level)
 * and delegates status/login to the pi CLI.
 */
export class McpService {
  private readonly userPath: string;

  constructor(agentDir = getAgentDir()) {
    this.userPath = agentMcpPath(agentDir);
  }

  private readUser(): Promise<McpFile> {
    return readJsonFile<McpFile>(this.userPath, {});
  }

  private writeUser(file: McpFile): Promise<void> {
    return writeJsonFile(this.userPath, file, true);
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

  async add(name: string, spec: McpAddSpec): Promise<PromptResult> {
    if (!SERVER_NAME_PATTERN.test(name)) return { ok: false, error: "서버 이름은 문자/숫자/_/- 만 가능" };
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

  async remove(name: string): Promise<PromptResult> {
    const file = await this.readUser();
    if (!file.mcpServers?.[name]) return { ok: false, error: `서버 없음: ${name}` };
    delete file.mcpServers[name];
    await this.writeUser(file);
    return { ok: true };
  }

  async setEnabled(name: string, enabled: boolean): Promise<PromptResult> {
    const file = await this.readUser();
    const entry = file.mcpServers?.[name];
    if (!entry) return { ok: false, error: `서버 없음: ${name}` };
    if (enabled) delete entry.enabled;
    else entry.enabled = false;
    await this.writeUser(file);
    return { ok: true };
  }

  status(): Promise<McpCliResult> {
    return runCommand("pi", ["mcp", "list"]);
  }

  login(name: string): Promise<McpCliResult> {
    return runCommand("pi", ["mcp", "login", name]);
  }

  logout(name: string): Promise<McpCliResult> {
    return runCommand("pi", ["mcp", "logout", name]);
  }
}
