// Analysis of live data or a recording, from values already read: fuel trims by operating window,
// idle stability, warm-up. Reference values only from the 2003 FX35 service manual, with the
// page; the fuel-trim patterns are rules of thumb and say so — hypotheses, never a verdict.

import type { Series } from "./api";

/// Idle speed, P or N [EC p. EC-98].
export const IDLE_SPEC = { rpm: 650, tolerance: 50, page: "EC-98" };
/// Warmed up: coolant more than 70 °C [EC p. EC-138].
export const WARM_C = 70;
export const WARM_PAGE = "EC-138";
/// Rule of thumb (not the manual): total fuel trim beyond ±10 % is worth a look.
export const TRIM_FLAG = 10;

/// A value older than this at the time of a sample is not used with it.
const MAX_AGE_MS = 15_000;

export interface Window {
  /// Samples (by engine speed) that fell into the window.
  n: number;
  seconds: number;
  rpm: number | null;
  stft1: number | null;
  ltft1: number | null;
  stft2: number | null;
  ltft2: number | null;
  /// Short + long term, per bank (an approximation: the ECU may combine them otherwise).
  total1: number | null;
  total2: number | null;
}

export interface IdleStats {
  n: number;
  median: number;
  p5: number;
  p95: number;
  min: number;
  max: number;
  sd: number;
}

export interface Warmup {
  startC: number;
  endC: number;
  /// Minutes from the first coolant sample to the first one above 70 °C; null if never.
  toWarmMin: number | null;
  /// Average rise while below 70 °C, °C per minute.
  ratePerMin: number | null;
  /// The recording started already warm.
  startedWarm: boolean;
}

export type Hint = "leakIdle" | "leanAll" | "richAll" | "banks" | "none";

export interface Analysis {
  /// Which of the needed values are missing from the data.
  missing: string[];
  idle: Window;
  rev: Window;
  driving: Window;
  idleStats: IdleStats | null;
  warmup: Warmup | null;
  hints: Hint[];
  fuel: Fuel | null;
}

/// Fuel estimate from mass air flow (docs/consult-tools.md): warm closed loop only, where the mixture
/// is close to stoichiometric. A model, not a measurement.
export const FUEL = { afr: 14.7, densityGperL: 745, minKm: 1 };

export interface Fuel {
  /// Median at warm idle, L/h.
  idleLph: number | null;
  /// Over moving closed-loop samples, L/100 km (at least FUEL.minKm).
  driveL100: number | null;
  litres: number;
  km: number;
  /// Share of the recording's time the estimate covers.
  coverage: number;
}


/// The value of `s` at time `t`: the last sample at or before `t`, if it is fresh enough.
function at(s: Series | undefined, t: number, cursor: { i: number }, maxAge = MAX_AGE_MS): number | undefined {
  if (!s) return undefined;
  while (cursor.i + 1 < s.t.length && s.t[cursor.i + 1] <= t) cursor.i++;
  if (s.t[cursor.i] === undefined || s.t[cursor.i] > t || t - s.t[cursor.i] > maxAge) return undefined;
  return s.v[cursor.i];
}

function median(v: number[]): number | null {
  if (v.length === 0) return null;
  const a = [...v].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

function quantile(sorted: number[], q: number): number {
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

type Row = { t: number; rpm: number; speed?: number; ect?: number; maf?: number; sys?: number; sys2?: number; stft1?: number; ltft1?: number; stft2?: number; ltft2?: number };

function window(rows: Row[]): Window {
  const pick = (k: keyof Row) => median(rows.map((r) => r[k]).filter((v): v is number => v !== undefined));
  const stft1 = pick("stft1");
  const ltft1 = pick("ltft1");
  const stft2 = pick("stft2");
  const ltft2 = pick("ltft2");
  const sum = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);
  let seconds = 0;
  for (let i = 1; i < rows.length; i++) {
    const d = rows[i].t - rows[i - 1].t;
    if (d < MAX_AGE_MS) seconds += d / 1000;
  }
  return { n: rows.length, seconds, rpm: pick("rpm"), stft1, ltft1, stft2, ltft2, total1: sum(stft1, ltft1), total2: sum(stft2, ltft2) };
}

/// The fuel system status (PID 03) is read rarely and changes rarely: its last value holds this long.
const STATUS_AGE_MS = 60_000;

/// Closed loop (PID 03 = 2) on bank 1, and on bank 2 when the ECU reports it. An unknown status is
/// not closed loop: those samples stay out of the trim windows.
const closedLoop = (r: Row) => r.sys === 2 && (r.sys2 === undefined || r.sys2 === 2 || r.sys2 === 0);

export function analyse(series: Series[], factor = 1): Analysis {
  const lph = (maf: number) => ((maf * 3600) / (FUEL.afr * FUEL.densityGperL)) * factor;
  const by = new Map(series.map((s) => [s.id, s]));
  const need = ["rpm", "speed", "ect", "fuel_sys1", "stft1", "ltft1"];
  const missing = need.filter((id) => !by.get(id)?.t.length);
  const rpmS = by.get("rpm");
  const rows: Row[] = [];
  if (rpmS) {
    const cur: Record<string, { i: number }> = {};
    const get = (id: string, t: number, maxAge?: number) => at(by.get(id), t, (cur[id] ??= { i: 0 }), maxAge);
    rpmS.t.forEach((t, i) => {
      rows.push({
        t,
        rpm: rpmS.v[i],
        speed: get("speed", t),
        ect: get("ect", t),
        maf: get("maf", t),
        sys: get("fuel_sys1", t, STATUS_AGE_MS),
        sys2: get("fuel_sys2", t, STATUS_AGE_MS),
        stft1: get("stft1", t),
        ltft1: get("ltft1", t),
        stft2: get("stft2", t),
        ltft2: get("ltft2", t),
      });
    });
  }
  const warm = (r: Row) => r.ect !== undefined && r.ect > WARM_C && closedLoop(r);
  const standing = (r: Row) => r.speed === 0;
  const idleRows = rows.filter((r) => warm(r) && standing(r) && r.rpm > 400 && r.rpm < 1000);
  const revRows = rows.filter((r) => warm(r) && standing(r) && r.rpm >= 2200 && r.rpm <= 2800);
  const driveRows = rows.filter((r) => warm(r) && r.speed !== undefined && r.speed > 10);
  const idle = window(idleRows);
  const rev = window(revRows);
  const driving = window(driveRows);

  let idleStats: IdleStats | null = null;
  if (idleRows.length >= 10) {
    const a = idleRows.map((r) => r.rpm).sort((x, y) => x - y);
    const mean = a.reduce((s, x) => s + x, 0) / a.length;
    const sd = Math.sqrt(a.reduce((s, x) => s + (x - mean) ** 2, 0) / (a.length - 1));
    idleStats = { n: a.length, median: quantile(a, 0.5), p5: quantile(a, 0.05), p95: quantile(a, 0.95), min: a[0], max: a[a.length - 1], sd };
  }

  let warmup: Warmup | null = null;
  const ect = by.get("ect");
  if (ect && ect.t.length >= 2) {
    const startC = ect.v[0];
    const endC = ect.v[ect.v.length - 1];
    const i = ect.v.findIndex((v) => v > WARM_C);
    const startedWarm = startC > WARM_C;
    const toWarmMin = !startedWarm && i > 0 ? (ect.t[i] - ect.t[0]) / 60_000 : null;
    const j = i > 0 ? i : ect.v.length - 1;
    const span = (ect.t[j] - ect.t[0]) / 60_000;
    const ratePerMin = !startedWarm && span > 0.5 ? (ect.v[j] - startC) / span : null;
    warmup = { startC, endC, toWarmMin, ratePerMin, startedWarm };
  }

  const hints: Hint[] = [];
  const both = (w: Window) => [w.total1, w.total2].filter((v): v is number => v !== null);
  const allT = [...both(idle), ...both(rev), ...both(driving)];
  // Each bank against itself: idle well above zero and clearly lower at 2500 rpm.
  const leakOn = (i: number | null, r: number | null) => i !== null && r !== null && i >= TRIM_FLAG && r <= i - 5;
  if (idle.n >= 10 && rev.n >= 10 && (leakOn(idle.total1, rev.total1) || leakOn(idle.total2, rev.total2))) {
    hints.push("leakIdle");
  } else if (allT.length >= 2 && allT.every((v) => v >= TRIM_FLAG)) {
    hints.push("leanAll");
  }
  if (allT.length >= 2 && allT.every((v) => v <= -TRIM_FLAG)) hints.push("richAll");
  for (const w of [idle, rev, driving]) {
    if (w.n >= 10 && w.total1 !== null && w.total2 !== null && Math.abs(w.total1 - w.total2) >= TRIM_FLAG) {
      hints.push("banks");
      break;
    }
  }
  if (hints.length === 0 && (idle.n >= 10 || rev.n >= 10 || driving.n >= 10)) hints.push("none");

  // Fuel: each interval between two engine speed samples counts with the state at its start.
  let fuel: Fuel | null = null;
  if (by.get("maf")?.t.length) {
    let total = 0;
    let counted = 0;
    let litres = 0;
    let km = 0;
    let driveL = 0;
    let driveKm = 0;
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i - 1];
      const dt = (rows[i].t - r.t) / 1000;
      if (dt <= 0 || dt * 1000 > MAX_AGE_MS) continue;
      total += dt;
      if (!warm(r) || r.maf === undefined || r.speed === undefined) continue;
      counted += dt;
      const l = (lph(r.maf) * dt) / 3600;
      const d = (r.speed * dt) / 3600;
      litres += l;
      km += d;
      if (r.speed > 10) {
        driveL += l;
        driveKm += d;
      }
    }
    const idleMaf = idleRows.map((r) => r.maf).filter((v): v is number => v !== undefined);
    const m = median(idleMaf);
    fuel = {
      idleLph: idleMaf.length >= 10 && m !== null ? lph(m) : null,
      driveL100: driveKm >= FUEL.minKm ? (driveL / driveKm) * 100 : null,
      litres,
      km,
      coverage: total > 0 ? counted / total : 0,
    };
  }

  return { missing, idle, rev, driving, idleStats, warmup, hints, fuel };
}
