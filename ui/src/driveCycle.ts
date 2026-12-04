// The driving pattern that sets every monitor of the 2003 FX35 VQ35DE to "complete", from its
// service manual (section EC, "How to Set SRT Code" / "Driving Pattern", EC-77…EC-79). The program
// only watches speed, coolant and engine speed while live data runs, and marks what it saw; whether
// a monitor is done is what the ECU says afterwards (Readiness).

export interface CycleState {
  /// Coolant when the engine was seen starting; `null` if the start was not seen.
  startEct: number | null;
  /// The car moved before the coolant passed 70 °C.
  movedCold: boolean;
  warmedAtIdle: boolean;
  /// *1: 90 km/h, pedal released over 10 s, 90 km/h again.
  kickStage: 0 | 1 | 2 | 3;
  /// Minutes at a steady 86–96 km/h with a warm engine.
  steadyMin: number;
  /// Stop-and-go cycles to 50–55 km/h and back.
  cycles: number;
  /// Minutes at 86–96 km/h after the engine has run 17 minutes.
  lateMin: number;
  /// Minutes the engine was seen running.
  runMin: number;
}

export const fresh = (): CycleState => ({
  startEct: null,
  movedCold: false,
  warmedAtIdle: false,
  kickStage: 0,
  steadyMin: 0,
  cycles: 0,
  lateMin: 0,
  runMin: 0,
});

/// Targets read off the chart on EC-78 (minutes) and the text on EC-79.
export const TARGET = { steadyMin: 9, cycles: 10, lateMin: 3, lateAfterMin: 17, warmC: 70, coldMaxC: 35, coldMinC: -10 };

const MAX_STEP_MS = 5000;

export class DriveCycle {
  s: CycleState = fresh();
  private last: Record<string, number> = {};
  private lastT: number | null = null;
  private kickPeak = 0;
  private kickDropStart: number | null = null;
  private goStage: 0 | 1 | 2 = 0;
  private holdStart: number | null = null;
  /// The engine was seen stopped, so its start can be seen too (not live data begun mid-drive).
  private sawStopped = false;

  reset() {
    this.sawStopped = false;
    this.s = fresh();
    this.last = {};
    this.lastT = null;
    this.kickStage0();
    this.goStage = 0;
    this.holdStart = null;
  }

  private kickStage0() {
    this.kickPeak = 0;
    this.kickDropStart = null;
  }

  /// One live sample: its time (ms) and the values it carried.
  feed(t: number, values: [string, number][]) {
    for (const [id, v] of values) this.last[id] = v;
    const { rpm, speed, ect } = this.last;
    if (this.lastT !== null && t < this.lastT) this.lastT = null; // live data restarted: its clock too
    const dt = this.lastT === null ? 0 : Math.min(t - this.lastT, MAX_STEP_MS);
    this.lastT = t;
    if (rpm === undefined || speed === undefined || ect === undefined) return;
    const s = this.s;
    const running = rpm > 300;
    if (!running) {
      this.sawStopped = true;
      return;
    }
    if (s.startEct === null && this.sawStopped) s.startEct = ect;
    s.runMin += dt / 60_000;
    if (s.startEct !== null) {
      if (ect <= TARGET.warmC && speed > 2) s.movedCold = true;
      if (ect > TARGET.warmC && !s.movedCold) s.warmedAtIdle = true;
    }
    const warm = ect > TARGET.warmC;

    // *1: reach 90, let it roll down for over 10 s, reach 90 again.
    if (warm && s.kickStage < 3) {
      if (s.kickStage === 0 && speed >= 88) {
        s.kickStage = 1;
        this.kickPeak = speed;
      } else if (s.kickStage === 1) {
        if (speed >= this.kickPeak) {
          this.kickPeak = speed;
          this.kickDropStart = null;
        } else if (speed < this.kickPeak - 2) {
          this.kickDropStart ??= t;
          if (t - this.kickDropStart >= 10_000) s.kickStage = 2;
        }
      } else if (s.kickStage === 2 && speed >= 88) {
        s.kickStage = 3;
      }
    }

    const inBand = speed >= 86 && speed <= 96;
    if (warm && inBand) {
      s.steadyMin += dt / 60_000;
      if (s.runMin >= TARGET.lateAfterMin) s.lateMin += dt / 60_000;
    }

    // Stop-and-go: from a stop, up to 50–55 km/h held about 20 s, back to a stop.
    if (warm) {
      if (speed < 3) {
        if (this.goStage === 2) s.cycles += 1;
        this.goStage = 1;
        this.holdStart = null;
      } else if (this.goStage === 1 && speed >= 48 && speed <= 57) {
        this.holdStart ??= t;
        if (t - this.holdStart >= 15_000) this.goStage = 2;
      } else if (this.goStage === 1 && speed > 57) {
        this.goStage = 0; // too fast for this pattern
      }
    }
  }
}
