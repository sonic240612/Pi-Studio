import os from "node:os";
import path from "node:path";

const HOME_DIR = os.homedir();
const USER_HOME = process.env.USERPROFILE ?? HOME_DIR;

export const STUDIO_PATHS = {
  LEGACY_GUI_DIR: path.join(HOME_DIR, ".pi-gui"),
  GUI_DIR: path.join(HOME_DIR, ".pi-studio"),
  CONFIG_FILE: path.join(USER_HOME, ".pi-studio", "config.json"),
  SKILL_PROFILES_FILE: path.join(HOME_DIR, ".pi-studio", "skill-profiles.json"),
  SYNC_PACKAGE_NAME: "pi-studio-sync",
} as const;

export function agentSettingsPath(agentDir: string): string {
  return path.join(agentDir, "settings.json");
}

export function agentModelsPath(agentDir: string): string {
  return path.join(agentDir, "models.json");
}

export function agentMcpPath(agentDir: string): string {
  return path.join(agentDir, "mcp.json");
}

export function agentSkillsDir(agentDir: string): string {
  return path.join(agentDir, "skills");
}

export function agentSyncPackageDir(agentDir: string): string {
  return path.join(agentDir, STUDIO_PATHS.SYNC_PACKAGE_NAME);
}
