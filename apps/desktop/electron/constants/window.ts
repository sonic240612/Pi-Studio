export const WINDOW_CONFIG = {
  APP_NAME: "Pi Studio",
  APP_USER_MODEL_ID: "dev.pistudio.desktop",
  REF_DISPLAY_WIDTH: 1920,
  REF_DISPLAY_HEIGHT: 1080,
  REF_WINDOW_WIDTH: 1500,
  REF_WINDOW_HEIGHT: 950,
  /** Sidebar fixed width (264px) baseline minimum window dimensions. */
  MIN_WIDTH: 950,
  MIN_HEIGHT: 640,
  DEFAULT_EXPORT_HTML_NAME: "pi-session.html",
} as const;

export const SAFE_EXTERNAL_URL_PATTERN = /^(https?|mailto):/i;
