import { TIME_MS } from "../constants/ui";

/** Human duration for the per-turn "Worked for …" label. */
export function fmtWorked(ms: number): string {
  const s = Math.max(1, Math.round(ms / TIME_MS.SECOND));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return rest ? `${m}m ${rest}s` : `${m}m`;
}

export function relTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const days = Math.floor(diff / TIME_MS.DAY);
  if (days >= 1) return `${days}d`;
  const hours = Math.floor(diff / TIME_MS.HOUR);
  if (hours >= 1) return `${hours}h`;
  const mins = Math.max(1, Math.floor(diff / TIME_MS.MINUTE));
  return `${mins}m`;
}
