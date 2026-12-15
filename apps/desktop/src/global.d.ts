import type { PiStudioApi } from "@pi-studio/shared";

declare global {
  interface Window {
    piGui: PiStudioApi;
  }
}

export {};
