// User thresholds: "warn me if coolant goes above 100 °C". The numbers are the user's own,
// not norms from the manual; the app only compares and beeps.

import { useEffect, useRef, useSyncExternalStore } from "react";

export interface Alarm {
  min: number | null;
  max: number | null;
}

export type Alarms = Record<string, Alarm>;

const KEY = "shindan.alarms";
const SOUND_KEY = "shindan.alarmSound";

function load(): Alarms {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Alarms) : {};
  } catch {
    return {};
  }
}

let alarms: Alarms = load();
let sound = (() => {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
})();
let snapshot = { alarms, sound };
const subs = new Set<() => void>();
const notify = () => {
  snapshot = { alarms, sound };
  subs.forEach((f) => f());
};

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(alarms));
    localStorage.setItem(SOUND_KEY, sound ? "on" : "off");
  } catch {
    // Storage unavailable: lasts until the program closes.
  }
}

export function setAlarm(id: string, alarm: Alarm | null) {
  const next = { ...alarms };
  if (!alarm || (alarm.min === null && alarm.max === null)) delete next[id];
  else next[id] = alarm;
  alarms = next;
  persist();
  notify();
}

export function setAlarmSound(on: boolean) {
  sound = on;
  persist();
  notify();
}

export function useAlarms(): { alarms: Alarms; sound: boolean } {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => snapshot,
  );
}

/// "low" / "high" when the value is past the user's threshold.
export function alarmState(alarm: Alarm | undefined, value: number | undefined): "low" | "high" | null {
  if (!alarm || value === undefined || !Number.isFinite(value)) return null;
  if (alarm.min !== null && value < alarm.min) return "low";
  if (alarm.max !== null && value > alarm.max) return "high";
  return null;
}

/// Ids whose value is past its threshold now.
export function activeAlarms(all: Alarms, latest: Record<string, number>): string[] {
  return Object.keys(all).filter((id) => alarmState(all[id], latest[id]) !== null);
}

/// Parses what the user typed: comma or point, empty means "no threshold".
export function parseLimit(text: string): number | null | undefined {
  const s = text.trim().replace(",", ".");
  if (!s) return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : undefined;
}

let audio: AudioContext | null = null;

export function beep() {
  try {
    audio ??= new AudioContext();
    const ctx = audio;
    [0, 0.22].forEach((delay) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + 0.18);
    });
  } catch {
    // No sound device: the tile still blinks.
  }
}

/// Beeps when a parameter crosses its threshold, then every 10 s while any stays past it.
export function useAlarmSound(active: string[], enabled: boolean) {
  const prev = useRef<Set<string>>(new Set());
  const last = useRef(0);
  const key = active.join(",");
  useEffect(() => {
    const now = Date.now();
    const fresh = active.some((id) => !prev.current.has(id));
    prev.current = new Set(active);
    if (!enabled || active.length === 0) return;
    if (fresh || now - last.current > 10_000) {
      last.current = now;
      beep();
    }
    // Re-checked on each tick through `key` and the 100 ms re-render; nothing to clean up.
  }, [key, enabled, Math.floor(Date.now() / 10_000)]); // eslint-disable-line react-hooks/exhaustive-deps
}
