// Transmission summary from TCM live data (Consult II, address 18), built while the run goes on:
// time in each gear, shifts, the measured ratio of each gear against the manual, converter
// lock-up at cruising speed. Uses the CIDs checked on the FX35 (1101 speed, 1104 turbine, 1107
// engine, 111C ratio, 130B gear) and, marked as candidates, 1110 TCC current and 110B ATF temperature.
// Values read at different moments are paired only when both are recent.

/// AT-351 gear ratios, RE5R05A. 3rd: AT-351 prints 1.417, the April 2003 specification sheet 1.472;
/// the FX35 measured 1.48 (2026-12-06), so 1.472 is used and the conflict is shown.
export const RATIOS = [3.54, 2.264, 1.472, 1.0, 0.834];
/// Rule of thumb, not the manual: a steady ratio this far from the nominal one is worth a look.
export const RATIO_FLAG = 0.05;
/// A gear counts as steady this long after the last change.
const STEADY_MS = 2000;
/// Two values are paired when each is at most this old.
const PAIR_MS = 2000;
/// Lock-up is looked at in 4th and 5th from this speed.
export const LOCKUP_KMH = 50;
/// Engine and turbine within this many rpm: the converter is (nearly) locked. Both read in 32 rpm steps.
export const LOCKED_RPM = 64;

interface Val {
  v: number;
  t: number;
}

export interface GearStats {
  seconds: number;
  ratios: number[];
}

export interface Shift {
  from: number;
  to: number;
  speed: number | null;
}

export class TcmStats {
  gears: GearStats[] = RATIOS.map(() => ({ seconds: 0, ratios: [] }));
  shifts: Shift[] = [];
  /// Engine − turbine in 4th/5th above LOCKUP_KMH.
  slip: number[] = [];
  tccLocked: number[] = [];
  atf: number[] = [];
  samples = 0;
  private last = new Map<number, Val>();
  private gearSince = 0;
  /// Ratios waiting for the next gear reading: kept only if the gear is still the same then.
  private pending: { gear: number; ratio: number }[] = [];

  reset() {
    this.gears = RATIOS.map(() => ({ seconds: 0, ratios: [] }));
    this.shifts = [];
    this.slip = [];
    this.tccLocked = [];
    this.atf = [];
    this.samples = 0;
    this.last.clear();
    this.gearSince = 0;
    this.pending = [];
  }

  private fresh(cid: number, t: number): number | undefined {
    const x = this.last.get(cid);
    return x && t - x.t <= PAIR_MS ? x.v : undefined;
  }

  add(t: number, cid: number, data: number[]) {
    if (data.length === 0) return;
    const a = data[0];
    this.samples++;
    const prevGear = this.last.get(0x130b);
    const value = (() => {
      switch (cid) {
        case 0x1101:
          return a;
        case 0x1104:
        case 0x1107:
          return a * 32;
        case 0x111c:
          return a / 64;
        case 0x130b:
          return a + 1;
        case 0x1110:
          return (a * 0.65) / 128;
        case 0x110b:
          return a - 40;
        default:
          return undefined;
      }
    })();
    if (value === undefined) return;

    if (cid === 0x130b) {
      if (value < 1 || value > RATIOS.length) return;
      for (const x of this.pending) if (x.gear === value) this.gears[value - 1].ratios.push(x.ratio);
      this.pending = [];
      if (prevGear && t - prevGear.t <= 10_000 && prevGear.v >= 1 && prevGear.v <= RATIOS.length) {
        this.gears[prevGear.v - 1].seconds += (t - prevGear.t) / 1000;
        if (prevGear.v !== value) {
          this.shifts.push({ from: prevGear.v, to: value, speed: this.fresh(0x1101, t) ?? null });
          this.gearSince = t;
        }
      } else {
        this.gearSince = t;
      }
    }
    this.last.set(cid, { v: value, t });

    const gear = this.fresh(0x130b, t);
    const speed = this.fresh(0x1101, t);
    if (cid === 0x111c && gear !== undefined && speed !== undefined && speed > 10 && t - this.gearSince >= STEADY_MS && value > 0) {
      this.pending.push({ gear, ratio: value });
    }
    const cruising = gear !== undefined && gear >= 4 && speed !== undefined && speed >= LOCKUP_KMH;
    if ((cid === 0x1104 || cid === 0x1107) && cruising) {
      const eng = this.fresh(0x1107, t);
      const turb = this.fresh(0x1104, t);
      if (eng !== undefined && turb !== undefined) this.slip.push(eng - turb);
    }
    if (cid === 0x1110 && cruising) this.tccLocked.push(value);
    if (cid === 0x110b) this.atf.push(value);
  }
}

export function median(v: number[]): number | null {
  if (v.length === 0) return null;
  const a = [...v].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
