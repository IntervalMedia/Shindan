import type { Series } from "./api";

/// A value older than this — or than three of its own polling intervals, whichever is longer — is
/// no longer shown or checked: a stale number on screen reads like a live one.
const STALE_MS = 15_000;

/// The latest values that are still current while live data runs; stale ones are left out, so tiles
/// show "—" and alarms stay quiet for them.
export function freshValues(latest: Record<string, number>, history: Map<string, Series>, now: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, v] of Object.entries(latest)) {
    const t = history.get(id)?.t;
    if (!t || t.length === 0) continue;
    const last = t[t.length - 1];
    const step = t.length > 1 ? last - t[t.length - 2] : 0;
    if (now - last <= Math.max(STALE_MS, 3 * step)) out[id] = v;
  }
  return out;
}
