import type { PiStudioApi } from "@pi-studio/shared";

/**
 * Single access point to the preload IPC bridge (`window.piGui`).
 * Isolates renderer modules from direct global window coupling.
 */
export function getPiStudioClient(): PiStudioApi {
  return window.piGui;
}

export const piClient: PiStudioApi = new Proxy({} as PiStudioApi, {
  get(_target, prop: keyof PiStudioApi) {
    const api = window.piGui;
    const value = api[prop];
    return typeof value === "function" ? value.bind(api) : value;
  },
});
