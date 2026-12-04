// Guided learning procedures of the 2003 FX35 service manual, "without CONSULT-II" (section EC,
// EC-63…EC-64; docs/learning.md). The program only shows the steps, counts the waits and checks
// OBD live data the user started; nothing is sent to the car for them.

/// How a step moves on.
export type StepKind =
  /// The user does it and presses Next.
  | "do"
  /// The user does it, presses "Done", then a countdown runs; at its end a beep and the next step.
  | "wait"
  /// Starts by itself when the step before ends: a countdown, then a beep and the next step.
  | "timed"
  /// Counts up until the user presses the button (the MIL stays on).
  | "hold"
  /// Next only once the program is disconnected (the ignition goes off next).
  | "offline"
  /// Conditions of the idle air volume learning, from live data and ticks.
  | "conditions"
  /// Idle speed and ignition timing from live data.
  | "result";

export interface Step {
  id: string;
  kind: StepKind;
  seconds?: number;
}

export type ProcedureId = "pedal" | "throttle" | "idle";

const pedal: Step[] = [
  { id: "offline", kind: "offline" },
  { id: "pedalReleased", kind: "do" },
  { id: "ignOn2", kind: "wait", seconds: 2 },
  { id: "ignOff10", kind: "wait", seconds: 10 },
  { id: "ignOn2", kind: "wait", seconds: 2 },
  { id: "ignOff10", kind: "wait", seconds: 10 },
];

const throttle: Step[] = [
  { id: "pedalReleased", kind: "do" },
  { id: "ignOn", kind: "do" },
  { id: "ignOffThrottle", kind: "wait", seconds: 10 },
];

export const PROCEDURES: Record<ProcedureId, { page: string; steps: Step[] }> = {
  pedal: { page: "EC-63", steps: [...pedal, { id: "done", kind: "do" }] },
  throttle: { page: "EC-63", steps: [{ id: "offline", kind: "offline" }, ...throttle, { id: "done", kind: "do" }] },
  idle: {
    page: "EC-63, EC-64",
    steps: [
      ...pedal,
      ...throttle,
      { id: "warmUp", kind: "conditions" },
      { id: "offline", kind: "offline" },
      { id: "ignOff10", kind: "wait", seconds: 10 },
      { id: "ignOn3", kind: "wait", seconds: 3 },
      { id: "pump5", kind: "timed", seconds: 5 },
      { id: "wait7", kind: "timed", seconds: 7 },
      { id: "holdMil", kind: "hold", seconds: 20 },
      { id: "release3", kind: "timed", seconds: 3 },
      { id: "start20", kind: "wait", seconds: 20 },
      { id: "rev", kind: "do" },
      { id: "check", kind: "result" },
    ],
  },
};

/// Conditions of the idle air volume learning (EC-63).
export const IDLE_CONDITIONS = {
  ect: [70, 100] as [number, number],
  batteryAbove: 12.9,
};

/// The result of the idle air volume learning (EC-64): idle speed and ignition timing in P or N.
export const IDLE_RESULT = {
  rpm: [600, 700] as [number, number],
  timing: [10, 20] as [number, number],
  page: "EC-64",
};

/// Things the user has to confirm: the program cannot see them over OBD.
export const IDLE_TICKS = ["pn", "loads", "steering", "atf"] as const;

export function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
