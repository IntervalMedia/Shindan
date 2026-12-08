import type { Dict } from "./i18n";

const DECIMALS: Record<string, number> = {
  load: 1,
  stft1: 1,
  ltft1: 1,
  stft2: 1,
  ltft2: 1,
  timing: 1,
  maf: 2,
  fuel_lph: 1,
  fuel_l100: 1,
  fuel_trip: 1,
  tps: 1,
  evap_purge: 1,
  fuel_level: 1,
  module_voltage: 2,
  abs_load: 1,
  lambda_cmd: 3,
  rel_tps: 1,
};

export function formatValue(id: string, v: number | undefined): string {
  if (v === undefined || Number.isNaN(v)) return "—";
  if (/^o2_/.test(id)) return v.toFixed(3);
  if (/^o2trim_/.test(id)) return v.toFixed(1);
  return v.toFixed(DECIMALS[id] ?? 0);
}

/// Values shown as text: fuel system status (PID 03).
export function formatText(t: Dict, id: string, v: number | undefined): string | null {
  if (id === "fuel_sys1" || id === "fuel_sys2") return v === undefined ? "—" : (t.fuelStatus[v] ?? `0x${hex(v)}`);
  return null;
}

export function hex(v: number): string {
  return v.toString(16).toUpperCase().padStart(2, "0");
}

export function ecuName(a: number | null): string {
  return a === null ? "—" : `0x${hex(a)}`;
}

export function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
