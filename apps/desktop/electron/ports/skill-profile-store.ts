import type { SkillRow } from "@pi-studio/shared";

/**
 * Abstraction for skill storage & per-session skill profiles (DIP).
 * High-level session orchestration depends on this port rather than concrete SkillService.
 */
export interface SkillProfileStore {
  readonly storeDir: string;
  listGlobal(): Promise<SkillRow[]>;
  getProfile(sessionId: string): Promise<string[] | null>;
  setProfile(sessionId: string, names: string[]): Promise<void>;
}
