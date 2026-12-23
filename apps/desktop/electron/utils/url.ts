import { SAFE_EXTERNAL_URL_PATTERN } from "../constants/window.js";

export function isSafeExternalUrl(url: string): boolean {
  return Boolean(url) && SAFE_EXTERNAL_URL_PATTERN.test(url);
}
