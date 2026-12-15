import { getAgentDir, parseFrontmatter } from "@earendil-works/pi-coding-agent";
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export interface SkillRow {
  name: string;
  description: string;
  dir: string;
}

const GUI_DIR = path.join(os.homedir(), ".pi-studio");

async function hasSkillMd(dir: string): Promise<boolean> {
  try {
    await stat(path.join(dir, "SKILL.md"));
    return true;
  } catch {
    return false;
  }
}

/** Finds skill directories (containing SKILL.md) inside a root, up to depth 2. */
async function findSkillDirs(root: string): Promise<string[]> {
  const result: string[] = [];
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 2) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (await hasSkillMd(dir)) result.push(dir);
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith(".")) {
        await walk(path.join(dir, entry.name), depth + 1);
      }
    }
  };
  await walk(root, 0);
  return result;
}

function sanitizeName(name: string): string {
  return name.replace(/[^a-z0-9-]/gi, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "skill";
}

/**
 * Manages the global skill store (~/.pi/agent/skills, discovered by pi itself)
 * plus per-session enable profiles stored in ~/.pi-studio/skill-profiles.json.
 */
export class SkillService {
  readonly storeDir: string;
  private profileFile = path.join(GUI_DIR, "skill-profiles.json");

  constructor() {
    this.storeDir = path.join(getAgentDir(), "skills");
  }

  async listGlobal(): Promise<SkillRow[]> {
    const dirs = await findSkillDirs(this.storeDir);
    const rows: SkillRow[] = [];
    for (const dir of dirs) {
      try {
        const { readFile } = await import("node:fs/promises");
        const text = await readFile(path.join(dir, "SKILL.md"), "utf8");
        const { frontmatter } = parseFrontmatter(text);
        const name = typeof frontmatter.name === "string" ? frontmatter.name : path.basename(dir);
        const description = typeof frontmatter.description === "string" ? frontmatter.description : "";
        rows.push({ name, description, dir });
      } catch {
        rows.push({ name: path.basename(dir), description: "(SKILL.md 파싱 실패)", dir });
      }
    }
    return rows;
  }

  async installLocal(src: string): Promise<SkillRow> {
    if (!(await hasSkillMd(src))) throw new Error(`SKILL.md 없음: ${src}`);
    const text = await (await import("node:fs/promises")).readFile(path.join(src, "SKILL.md"), "utf8");
    const { frontmatter } = parseFrontmatter(text);
    const name = sanitizeName(typeof frontmatter.name === "string" ? frontmatter.name : path.basename(src));
    const target = path.join(this.storeDir, name);
    await rm(target, { recursive: true, force: true });
    await mkdir(this.storeDir, { recursive: true });
    await cp(src, target, { recursive: true });
    return { name, description: typeof frontmatter.description === "string" ? frontmatter.description : "", dir: target };
  }

  async installGit(url: string): Promise<SkillRow> {
    const temp = await mkdtemp(path.join(os.tmpdir(), "pi-studio-git-"));
    try {
      const clone = await new Promise<number>((resolve) => {
        const child =
          process.platform === "win32"
            ? spawn("cmd.exe", ["/c", "git", "clone", "--depth", "1", url, temp], { stdio: "pipe" })
            : spawn("git", ["clone", "--depth", "1", url, temp], { stdio: "pipe" });
        child.on("close", (code) => resolve(code ?? 1));
        child.on("error", () => resolve(1));
      });
      if (clone !== 0) throw new Error(`git clone 실패 (exit ${clone}): ${url}`);
      const candidates = await findSkillDirs(temp);
      // Prefer a skills/ subdirectory skill, then repo root.
      const chosen =
        candidates.find((dir) => path.basename(path.dirname(dir)) === "skills") ??
        candidates.find((dir) => dir === temp) ??
        candidates[0];
      if (!chosen) throw new Error(`스킬(SKILL.md)을 찾지 못함: ${url}`);
      const text = await (await import("node:fs/promises")).readFile(path.join(chosen, "SKILL.md"), "utf8");
      const { frontmatter } = parseFrontmatter(text);
      const name = sanitizeName(typeof frontmatter.name === "string" ? frontmatter.name : path.basename(chosen));
      const target = path.join(this.storeDir, name);
      await rm(target, { recursive: true, force: true });
      await mkdir(this.storeDir, { recursive: true });
      await cp(chosen, target, { recursive: true });
      return { name, description: typeof frontmatter.description === "string" ? frontmatter.description : "", dir: target };
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  }

  async installNpm(pkgSpec: string): Promise<SkillRow> {
    const temp = await mkdtemp(path.join(os.tmpdir(), "pi-studio-npm-"));
    try {
      const install = await new Promise<number>((resolve) => {
        const child =
          process.platform === "win32"
            ? spawn("cmd.exe", ["/c", "npm", "install", "--prefix", temp, "--no-save", "--no-audit", "--no-fund", pkgSpec], {
                stdio: "pipe",
              })
            : spawn("npm", ["install", "--prefix", temp, "--no-save", "--no-audit", "--no-fund", pkgSpec], {
                stdio: "pipe",
              });
        child.on("close", (code) => resolve(code ?? 1));
        child.on("error", () => resolve(1));
      });
      if (install !== 0) throw new Error(`npm install 실패 (exit ${install}): ${pkgSpec}`);
      const specName = pkgSpec.replace(/^npm:/, "").split("@")[0];
      const pkgDir = path.join(temp, "node_modules", specName);
      const candidates = await findSkillDirs(pkgDir);
      if (candidates.length === 0) throw new Error(`패키지에 스킬 없음: ${pkgSpec}`);
      await mkdir(this.storeDir, { recursive: true });
      let last: SkillRow | null = null;
      for (const dir of candidates) {
        const text = await (await import("node:fs/promises")).readFile(path.join(dir, "SKILL.md"), "utf8");
        const { frontmatter } = parseFrontmatter(text);
        const name = sanitizeName(typeof frontmatter.name === "string" ? frontmatter.name : path.basename(dir));
        const target = path.join(this.storeDir, name);
        await rm(target, { recursive: true, force: true });
        await cp(dir, target, { recursive: true });
        last = { name, description: typeof frontmatter.description === "string" ? frontmatter.description : "", dir: target };
      }
      if (!last) throw new Error("스킬 복사 실패");
      return last;
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  }

  async remove(name: string): Promise<void> {
    await rm(path.join(this.storeDir, name), { recursive: true, force: true });
  }

  private async loadProfiles(): Promise<Record<string, string[]>> {
    try {
      const { readFile } = await import("node:fs/promises");
      return JSON.parse(await readFile(this.profileFile, "utf8")) as Record<string, string[]>;
    } catch {
      return {};
    }
  }

  async getProfile(sessionId: string): Promise<string[] | null> {
    const profiles = await this.loadProfiles();
    return profiles[sessionId] ?? null;
  }

  async setProfile(sessionId: string, names: string[]): Promise<void> {
    await mkdir(GUI_DIR, { recursive: true });
    const profiles = await this.loadProfiles();
    profiles[sessionId] = names;
    const { writeFile } = await import("node:fs/promises");
    await writeFile(this.profileFile, JSON.stringify(profiles, null, 2));
  }
}
