// "Check the car in 10 minutes": codes and readiness, then three engine phases on live OBD data
// (warm idle, 2,000 rpm, 2,500 rpm), each compared with the 2003 FX35 service manual. Reference
// values only from the manual with the page; the fuel-trim limit is a rule of thumb and says so.
// Nothing new is sent to the car: codes (03/07/01) and live data are the reads the program already
// makes.

import type { CodesInfo, Series } from "./api";
import { IDLE_SPEC, TRIM_FLAG, WARM_C } from "./analyse";
import { REFERENCE } from "./reference";

export type PhaseId = "idle" | "rev2000" | "rev2500";
export type Status = "ok" | "warn" | "unknown" | "info";

export interface Phase {
  id: PhaseId;
  /// Values to poll (those the ECU has).
  ids: string[];
  /// Engine speed window, rpm.
  rpm: [number, number];
  /// Seconds inside the window needed.
  seconds: number;
}

export const PHASES: Phase[] = [
  { id: "idle", ids: ["rpm", "speed", "ect", "maf", "load", "timing", "stft1", "ltft1", "stft2", "ltft2", "fuel_sys1"], rpm: [400, 1000], seconds: 60 },
  // Few values: the front O2 sensors have to be read often enough to see them switch.
  { id: "rev2000", ids: ["rpm", "o2_b1s1", "o2_b2s1", "timing"], rpm: [1850, 2150], seconds: 30 },
  { id: "rev2500", ids: ["rpm", "maf", "load"], rpm: [2350, 2650], seconds: 15 },
];

export interface Check {
  /// Key into the dictionary's check names.
  name: string;
  value: string;
  ref: string;
  page: string;
  status: Status;
  /// O2 switching rows: the numbers, worded by the interface.
  o2?: { per10: number; min: number; max: number; rate: number };
}

/// O2 sensor switching [EC-138 Data Monitor reference; EC-224 voltage check]: at 2,000 rpm, warm, no
/// load, between 0–0.3 V and 0.6–1.0 V more than 5 times in 10 s; never above 1.0 V.
export const O2 = { low: 0.3, high: 0.6, max: 1.0, per10s: 5, pages: "EC-138, EC-224" };

const median = (v: number[]) => {
  if (v.length === 0) return null;
  const a = [...v].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

/// The newest value of `s` at or before `t`, at most `maxAge` ms old.
function at(s: Series | undefined, t: number, maxAge = 3000): number | undefined {
  if (!s || s.t.length === 0) return undefined;
  let lo = 0;
  let hi = s.t.length - 1;
  if (s.t[0] > t) return undefined;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s.t[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  return t - s.t[lo] <= maxAge ? s.v[lo] : undefined;
}

export interface PhaseData {
  /// Seconds spent inside the conditions so far.
  good: number;
  /// Why the conditions are not met right now, if they are not.
  waiting: "rpm" | "warm" | "moving" | null;
  /// Time spans (ms) that count.
  spans: [number, number][];
}

/// How much of the phase is done, from what live data has read since the phase started.
export function phaseData(p: Phase, by: Map<string, Series>, warmChecked: boolean): PhaseData {
  const rpm = by.get("rpm");
  const spans: [number, number][] = [];
  let good = 0;
  let waiting: PhaseData["waiting"] = "rpm";
  if (!rpm || rpm.t.length < 2) return { good, waiting, spans };
  for (let i = 1; i < rpm.t.length; i++) {
    const t = rpm.t[i - 1];
    const dt = rpm.t[i] - t;
    const r = rpm.v[i - 1];
    const speed = at(by.get("speed"), t);
    const ect = at(by.get("ect"), t, 15_000);
    let w: PhaseData["waiting"] = null;
    if (speed !== undefined && speed > 0) w = "moving";
    else if (!warmChecked && (ect === undefined || ect <= WARM_C)) w = "warm";
    else if (r < p.rpm[0] || r > p.rpm[1]) w = "rpm";
    if (i === rpm.t.length - 1) waiting = w;
    if (w === null && dt > 0 && dt < 3000) {
      good += dt / 1000;
      const last = spans[spans.length - 1];
      if (last && last[1] === t) last[1] = rpm.t[i];
      else spans.push([t, rpm.t[i]]);
    }
  }
  return { good, waiting, spans };
}

const inSpans = (t: number, spans: [number, number][]) => spans.some(([a, b]) => t >= a && t <= b);

function values(by: Map<string, Series>, id: string, spans: [number, number][]): number[] {
  const s = by.get(id);
  if (!s) return [];
  return s.v.filter((_, i) => inSpans(s.t[i], spans));
}

const range = (name: string, v: number | null, r: [number, number], page: string, digits = 1): Check => ({
  name,
  value: v === null ? "—" : v.toFixed(digits),
  ref: `${r[0]}–${r[1]}`,
  page,
  status: v === null ? "unknown" : v >= r[0] && v <= r[1] ? "ok" : "warn",
});

/// O2 switching cycles: low → high → low counts as one.
function cycles(v: number[]): number {
  let n = 0;
  let state: "low" | "high" | null = null;
  let wentHigh = false;
  for (const x of v) {
    if (x < O2.low) {
      if (state === "high" && wentHigh) {
        n++;
        wentHigh = false;
      }
      state = "low";
    } else if (x > O2.high) {
      if (state === "low") wentHigh = true;
      state = "high";
    }
  }
  return n;
}

export function phaseChecks(p: Phase, by: Map<string, Series>, d: PhaseData): Check[] {
  const med = (id: string) => median(values(by, id, d.spans));
  const out: Check[] = [];
  if (p.id === "idle") {
    out.push(range("idleRpm", med("rpm"), [IDLE_SPEC.rpm - IDLE_SPEC.tolerance, IDLE_SPEC.rpm + IDLE_SPEC.tolerance], IDLE_SPEC.page, 0));
    out.push(range("mafIdle", med("maf"), REFERENCE.maf.idle!, REFERENCE.maf.page, 2));
    out.push(range("loadIdle", med("load"), REFERENCE.load.idle!, REFERENCE.load.page));
    out.push(range("timingIdle", med("timing"), REFERENCE.timing.idle!, REFERENCE.timing.page));
    for (const b of [1, 2]) {
      const s = med(`stft${b}`);
      const l = med(`ltft${b}`);
      const total = s === null || l === null ? null : s + l;
      out.push({
        name: `trim${b}`,
        value: total === null ? "—" : `${total >= 0 ? "+" : ""}${total.toFixed(1)} %`,
        ref: `±${TRIM_FLAG} %`,
        page: "",
        status: total === null ? "unknown" : Math.abs(total) < TRIM_FLAG ? "ok" : "warn",
      });
    }
  } else if (p.id === "rev2000") {
    out.push(range("timing2000", med("timing"), REFERENCE.timing.at!.range, REFERENCE.timing.page));
    for (const b of [1, 2]) {
      const v = values(by, `o2_b${b}s1`, d.spans);
      const seconds = d.good;
      const rate = seconds > 0 ? v.length / seconds : 0;
      const per10 = seconds > 0 ? (cycles(v) / seconds) * 10 : 0;
      const max = v.length ? Math.max(...v) : null;
      const min = v.length ? Math.min(...v) : null;
      const shapeOk = max !== null && min !== null && max > O2.high && min < O2.low && max <= O2.max;
      // Too few readings a second cannot show a sensor that switches about once a second.
      const status: Status = v.length === 0 ? "unknown" : per10 > O2.per10s && shapeOk ? "ok" : rate < 3 ? "unknown" : "warn";
      out.push({
        name: `o2b${b}`,
        value: "—",
        ref: "",
        page: O2.pages,
        status,
        o2: v.length === 0 ? undefined : { per10, min: min!, max: max!, rate },
      });
    }
  } else {
    out.push(range("maf2500", med("maf"), REFERENCE.maf.at!.range, REFERENCE.maf.page, 2));
    out.push(range("load2500", med("load"), REFERENCE.load.at!.range, REFERENCE.load.page));
  }
  return out;
}

export function codeChecks(codes: CodesInfo): Check[] {
  const out: Check[] = [];
  const stored = codes.ecus.flatMap((e) => e.stored);
  const pending = codes.ecus.flatMap((e) => e.pending);
  const answered = codes.ecus.some((e) => e.storedAnswered);
  const mil = codes.ecus.some((e) => e.readiness?.mil);
  out.push({ name: "stored", value: stored.join(", ") || "0", ref: "0", page: "", status: !answered ? "unknown" : stored.length ? "warn" : "ok" });
  out.push({ name: "pending", value: pending.join(", ") || "0", ref: "0", page: "", status: pending.length ? "warn" : "ok" });
  out.push({ name: "mil", value: mil ? "on" : "off", ref: "off", page: "", status: mil ? "warn" : "ok" });
  const mons = codes.ecus.flatMap((e) => e.readiness?.monitors ?? []).filter((m) => m.supported && !m.continuous);
  const incomplete = mons.filter((m) => !m.complete);
  out.push({ name: "readiness", value: `${mons.length - incomplete.length} / ${mons.length}`, ref: `${mons.length} / ${mons.length}`, page: "", status: mons.length === 0 ? "unknown" : incomplete.length ? "info" : "ok" });
  return out;
}
