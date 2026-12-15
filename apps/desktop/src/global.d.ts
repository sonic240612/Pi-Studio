import type { PiGuiApi } from "@pi-gui/shared";

declare global {
  interface Window {
    piGui: PiGuiApi;
  }
}

export {};
