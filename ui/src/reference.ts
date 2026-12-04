// Reference values for OBD live data, only from the 2003 Infiniti FX35 (VQ35DE) service manual,
// section EC, "CONSULT-II Reference Value in Data Monitor", with the page. The same quantities as
// these OBD values: mass airflow (MASS AIRFLOW), calculated load (CAL/LD VALUE), ignition timing
// (IGN TIMING), coolant temperature (COOLAN TEMP/S). Conditions for all of them: engine warmed up,
// selector lever P or N, air conditioner off, no load.

export interface Reference {
  /// Range at idle.
  idle?: [number, number];
  /// Range at a fixed engine speed.
  at?: { rpm: number; range: [number, number] };
  /// After warming up: more than this.
  warmAbove?: number;
  page: string;
}

export const REFERENCE: Record<string, Reference> = {
  maf: { idle: [2.0, 6.0], at: { rpm: 2500, range: [7.0, 20.0] }, page: "EC-138" },
  load: { idle: [5, 35], at: { rpm: 2500, range: [5, 35] }, page: "EC-138" },
  timing: { idle: [13, 18], at: { rpm: 2000, range: [25, 45] }, page: "EC-138" },
  ect: { warmAbove: 70, page: "EC-137" },
};

/// Warm idle as the manual's idle values assume it: engine turning slowly, car standing, coolant
/// past 70 °C. Unknown (a value not polled) is not idle.
export function warmIdle(latest: Record<string, number>): boolean {
  const { rpm, speed, ect } = latest;
  return rpm !== undefined && rpm > 400 && rpm < 1000 && speed === 0 && ect !== undefined && ect > 70;
}

/// Outside the idle range while at warm idle: the tile is marked.
export function outsideAtIdle(id: string, value: number | undefined, idle: boolean): boolean {
  const r = REFERENCE[id]?.idle;
  return !!r && idle && value !== undefined && (value < r[0] || value > r[1]);
}
