export const PI_LIMITS = {
  SLASH_ARG_COMPLETIONS_MAX: 50,
  FIRST_MESSAGE_PREVIEW_LENGTH: 120,
  SESSION_ENTRY_ID_LENGTH: 8,
  WATCH_DEBOUNCE_MS: 250,
  ABORT_POLL_MAX_ATTEMPTS: 60,
  ABORT_POLL_INTERVAL_MS: 250,
  PTY_STDERR_LOG_SLICE: 400,
} as const;

export const UPDATE_TIMEOUTS_MS = {
  NPM_REGISTRY_FETCH: 8_000,
  GIT_COMMAND: 30_000,
  PI_UPDATE_CLI: 300_000,
  SDK_TOOL_PROBE: 10_000,
} as const;

export const SKILL_CONSTANTS = {
  SCAN_MAX_DEPTH: 2,
  SKILL_DOC_FILENAME: "SKILL.md",
  DEFAULT_SKILL_NAME: "skill",
  GIT_TEMP_PREFIX: "pi-studio-git-",
  NPM_TEMP_PREFIX: "pi-studio-npm-",
} as const;

export const NPM_REGISTRY_URL = "https://registry.npmjs.org";
export const PI_CODING_AGENT_PACKAGE = "@earendil-works/pi-coding-agent";
