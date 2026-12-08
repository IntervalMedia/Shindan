// Acceleration runs found in a speed series: 0–60, 0–100 and 60–100 km/h. Times come from the
// ECU's vehicle speed (OBD 0D, whole km/h, a few readings a second), so they are as exact as the
// readings are frequent: each run carries the longest gap between readings inside it. Crossings of
// 60 and 100 are interpolated between two readings; the start of a standing run is the last reading
// at 0 km/h, which can make the time slightly longer than the real one.

import type { Series } from "./api";

export type RunKind = "0-60" | "0-100" | "60-100";

export interface Run {
  kind: RunKind;
  /// Seconds.
  time: number;
  /// Start, ms on the recording's clock.
  at: number;
  /// Longest gap between two readings inside the run, seconds: the uncertainty of the time.
  gap: number;
}

/// A run ends when the speed falls this much below its highest value so far…
const DROP_KMH = 3;
/// …or when readings stop for this long.
const MAX_GAP_MS = 2000;

/// Time when the speed crossed `v` between readings i-1 and i (linear between them).
function cross(s: Series, i: number, v: number): number {
  const v0 = s.v[i - 1];
  const v1 = s.v[i];
  const t0 = s.t[i - 1];
  const t1 = s.t[i];
  return v1 === v0 ? t1 : t0 + ((v - v0) / (v1 - v0)) * (t1 - t0);
}

export function findRuns(speed: Series | undefined): Run[] {
  if (!speed || speed.t.length < 3) return [];
  const runs: Run[] = [];
  const n = speed.t.length;
  for (let i = 1; i < n; i++) {
    const startStanding = speed.v[i - 1] === 0 && speed.v[i] > 0;
    const start60 = speed.v[i - 1] < 60 && speed.v[i] >= 60;
    if (!startStanding && !start60) continue;
    const t0 = startStanding ? speed.t[i - 1] : cross(speed, i, 60);
    let top = speed.v[i];
    let gap = speed.t[i] - speed.t[i - 1];
    let t60: number | null = start60 ? t0 : null;
    let t100: number | null = null;
    for (let j = i; j < n; j++) {
      const d = speed.t[j] - speed.t[j - 1];
      if (d > MAX_GAP_MS || speed.v[j] < top - DROP_KMH) break;
      gap = Math.max(gap, d);
      top = Math.max(top, speed.v[j]);
      if (t60 === null && speed.v[j - 1] < 60 && speed.v[j] >= 60) t60 = cross(speed, j, 60);
      if (speed.v[j - 1] < 100 && speed.v[j] >= 100) {
        t100 = cross(speed, j, 100);
        break;
      }
    }
    const g = gap / 1000;
    if (startStanding && t60 !== null) runs.push({ kind: "0-60", time: (t60 - t0) / 1000, at: t0, gap: g });
    if (startStanding && t100 !== null) runs.push({ kind: "0-100", time: (t100 - t0) / 1000, at: t0, gap: g });
    if (t60 !== null && t100 !== null) runs.push({ kind: "60-100", time: (t100 - t60) / 1000, at: t60, gap: g });
  }
  // A 60–100 found both inside a standing run and on its own crossing of 60 is the same run.
  return runs.filter((r, k) => runs.findIndex((x) => x.kind === r.kind && Math.abs(x.at - r.at) < 1) === k);
}
