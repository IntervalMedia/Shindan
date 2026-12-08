// Live fuel estimate from mass air flow and vehicle speed: instant L/h and L/100 km, and the
// average since live data started. The same model as the analysis (docs/consult-tools.md): fuel =
// air / 14.7, petrol 0.745 kg/L. A model, not a measurement: it reads high on overrun (the ECU cuts
// fuel, air still flows) and low at full throttle (the mixture is richer). The owner's correction
// factor from fill-ups scales every figure.

import type { ParamInfo } from "./api";
import { FUEL } from "./analyse";

/// Virtual values computed in the program; never polled from the ECU.
export const FUEL_IDS = ["fuel_lph", "fuel_l100", "fuel_trip"] as const;
export const FUEL_PARAMS: ParamInfo[] = [
  { id: "fuel_lph", pid: -1, unit: "L/h" },
  { id: "fuel_l100", pid: -1, unit: "L/100km" },
  { id: "fuel_trip", pid: -1, unit: "L/100km" },
];
/// What the fuel values need polled: MAF (PID 10) and vehicle speed (PID 0D).
export const FUEL_NEEDS = [0x10, 0x0d];
export const isFuel = (id: string) => (FUEL_IDS as readonly string[]).includes(id);

/// L/100 km is shown from this speed; below it the number would run away.
const MIN_KMH = 5;
/// The trip average is shown after this distance.
const MIN_TRIP_KM = 0.5;
/// Intervals longer than this (a gap in the data) are not counted.
const MAX_GAP_MS = 15_000;

const FACTOR_KEY = "shindan.fuelFactor";
export const FACTOR_MIN = 0.5;
export const FACTOR_MAX = 1.5;

export function loadFactor(): number {
  try {
    const v = Number(localStorage.getItem(FACTOR_KEY));
    return v >= FACTOR_MIN && v <= FACTOR_MAX ? v : 1;
  } catch {
    return 1;
  }
}

export function saveFactor(v: number) {
  try {
    localStorage.setItem(FACTOR_KEY, String(v));
  } catch {
    // Storage unavailable: lasts until the program closes.
  }
}

export const lphOf = (maf: number, factor: number) => ((maf * 3600) / (FUEL.afr * FUEL.densityGperL)) * factor;

export class FuelTrip {
  litres = 0;
  km = 0;
  private last: { t: number; lph: number; speed: number } | null = null;

  reset() {
    this.litres = 0;
    this.km = 0;
    this.last = null;
  }

  /// Fed with the newest MAF and speed after each sample; returns the virtual values to show.
  feed(t: number, maf: number | undefined, speed: number | undefined, factor: number): [string, number][] {
    if (maf === undefined) return [];
    const lph = lphOf(maf, factor);
    if (this.last && t > this.last.t && t - this.last.t <= MAX_GAP_MS) {
      const h = (t - this.last.t) / 3_600_000;
      this.litres += this.last.lph * h;
      this.km += this.last.speed * h;
    }
    this.last = { t, lph, speed: speed ?? 0 };
    const out: [string, number][] = [["fuel_lph", lph]];
    if (speed !== undefined && speed >= MIN_KMH) out.push(["fuel_l100", (lph / speed) * 100]);
    if (this.km >= MIN_TRIP_KM) out.push(["fuel_trip", (this.litres / this.km) * 100]);
    return out;
  }
}
