// Stall watch over Consult II live data (docs/consult-tools.md): the last 30 s of values are kept;
// when engine speed falls from running to 0, or the ECM stops answering while the engine ran, the
// 30 s before and up to 30 s after are kept as one event. An order of observations, not a cause.

export interface Sample {
  /// Milliseconds since live data started.
  t: number;
  cid: number;
  data: number[];
}

export interface StallEvent {
  /// Wall-clock time of the stall.
  at: Date;
  /// `t` of the stall, in the live data's own time.
  t: number;
  reason: "rpm" | "link";
  samples: Sample[];
  /// Still collecting the 30 s after.
  open: boolean;
  file?: string;
}

export const WINDOW_MS = 30_000;
const RPM_CID = 0x1201;
/// Running: over this. Stopped: under this (one step of 12.5 rpm is not 0 by noise).
const RUNNING_RPM = 400;
const STOPPED_RPM = 50;
/// The engine counts as running if it was seen running this recently.
const RECENT_MS = 10_000;

const rpmOf = (d: number[]) => (d.length === 2 ? (d[0] * 256 + d[1]) * 12.5 : null);

export class StallWatch {
  private buffer: Sample[] = [];
  private lastRunning = -Infinity;
  private current: StallEvent | null = null;

  constructor(private readonly onEvent: (e: StallEvent) => void) {}

  reset() {
    this.buffer = [];
    this.lastRunning = -Infinity;
    this.current = null;
  }

  add(s: Sample) {
    this.buffer.push(s);
    while (this.buffer.length && this.buffer[0].t < s.t - WINDOW_MS) this.buffer.shift();
    const cur = this.current;
    if (cur) {
      cur.samples.push(s);
      if (s.t - cur.t >= WINDOW_MS) this.close();
      return;
    }
    if (s.cid !== RPM_CID) return;
    const rpm = rpmOf(s.data);
    if (rpm === null) return;
    if (rpm > RUNNING_RPM) this.lastRunning = s.t;
    else if (rpm < STOPPED_RPM && s.t - this.lastRunning <= RECENT_MS) this.open(s.t, "rpm");
  }

  /// Live data ended. With an error while the engine was running: the ECM went quiet, an event of its
  /// own. Any open event is closed with what it has.
  end(error: boolean) {
    const lastT = this.buffer.length ? this.buffer[this.buffer.length - 1].t : 0;
    if (!this.current && error && lastT - this.lastRunning <= RECENT_MS && this.buffer.length) {
      this.open(lastT, "link");
    }
    this.close();
  }

  private open(t: number, reason: StallEvent["reason"]) {
    this.current = { at: new Date(), t, reason, samples: [...this.buffer], open: true };
    this.lastRunning = -Infinity;
    this.onEvent(this.current);
  }

  private close() {
    if (!this.current) return;
    this.current.open = false;
    this.onEvent(this.current);
    this.current = null;
  }
}

/// The last sample of `cid` at or before `t`, no older than 5 s.
export function valueAt(e: StallEvent, cid: number, t: number): Sample | null {
  let best: Sample | null = null;
  for (const s of e.samples) if (s.cid === cid && s.t <= t && (!best || s.t > best.t)) best = s;
  return best && t - best.t <= 5000 ? best : null;
}

export const OFFSETS = [-10_000, -5_000, -2_000, -1_000, 0, 2_000];
