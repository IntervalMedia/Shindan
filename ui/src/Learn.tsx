// Guided learning procedures (docs/learning.md): steps, timers and checks from OBD live data the
// user started. Nothing here sends anything to the car.

import { useEffect, useRef, useState } from "react";

import { beep } from "./alarms";
import { backend } from "./api";
import type { Dict } from "./i18n";
import { IDLE_CONDITIONS, IDLE_RESULT, IDLE_TICKS, median, PROCEDURES, type ProcedureId } from "./learnSteps";

interface Props {
  t: Dict;
  /// Connected in OBD mode.
  connected: boolean;
  /// OBD live data runs.
  live: boolean;
}

type Snapshot = { at: number; v: Record<string, number> };

const KEEP_MS = 20_000;

export function Learn({ t, connected, live }: Props) {
  const L = t.learn;
  const u = (x: string) => t.units[x] ?? x;
  const [proc, setProc] = useState<ProcedureId | null>(null);
  const [idx, setIdx] = useState(0);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [holdFrom, setHoldFrom] = useState<number | null>(null);
  const [ticks, setTicks] = useState<Set<string>>(new Set());
  const [now, setNow] = useState(Date.now());
  const samples = useRef<Snapshot[]>([]);

  // Live data samples, whichever page started them.
  useEffect(
    () =>
      backend.onSample((s) => {
        const at = Date.now();
        samples.current.push({ at, v: Object.fromEntries(s.values) });
        while (samples.current.length && samples.current[0].at < at - KEEP_MS) samples.current.shift();
      }),
    [],
  );

  const steps = proc ? PROCEDURES[proc].steps : [];
  const step = steps[idx];

  // Timed steps start by themselves.
  useEffect(() => {
    if (step?.kind === "timed") setEndsAt(Date.now() + (step.seconds ?? 0) * 1000);
    if (step?.kind === "hold") setHoldFrom(Date.now());
  }, [proc, idx, step?.kind, step?.seconds]);

  useEffect(() => {
    if (!proc) return;
    const id = window.setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [proc]);

  const next = () => {
    setEndsAt(null);
    setHoldFrom(null);
    setIdx((i) => i + 1);
  };

  // A countdown that ended: beep and move on.
  useEffect(() => {
    if (endsAt !== null && now >= endsAt) {
      beep();
      next();
    }
  }, [now, endsAt]);

  const choose = (p: ProcedureId | null) => {
    setProc(p);
    setIdx(0);
    setEndsAt(null);
    setHoldFrom(null);
    setTicks(new Set());
  };

  // Latest values from samples of the last few seconds.
  const fresh = samples.current.filter((s) => s.at > now - 5000);
  const latest: Record<string, number> = Object.assign({}, ...fresh.map((s) => s.v));

  if (!proc || !step) {
    return (
      <div className="panel learn">
        <h2>{L.title}</h2>
        <p>{L.intro}</p>
        <div className="learn-pick">
          {(Object.keys(PROCEDURES) as ProcedureId[]).map((p) => (
            <button key={p} className="secondary" onClick={() => choose(p)}>
              <b>{L.procs[p].title}</b>
              <span>{L.procs[p].hint}</span>
              <small className="muted">{L.source(PROCEDURES[p].page)}</small>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const left = endsAt !== null ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : null;
  const held = holdFrom !== null ? Math.floor((now - holdFrom) / 1000) : null;
  const toggle = (k: string) =>
    setTicks((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  // Conditions (EC-63).
  const voltage = latest.module_voltage;
  const cond = [
    { id: "ect", value: latest.ect, ok: latest.ect !== undefined ? latest.ect >= IDLE_CONDITIONS.ect[0] && latest.ect <= IDLE_CONDITIONS.ect[1] : null, unit: "°C" },
    { id: "speed", value: latest.speed, ok: latest.speed !== undefined ? latest.speed === 0 : null, unit: u("km/h") },
    { id: "battery", value: voltage, ok: voltage !== undefined ? voltage > IDLE_CONDITIONS.batteryAbove : null, unit: u("V") },
  ];
  const batteryTicked = voltage === undefined && ticks.has("battery");
  const condOk =
    cond.every((c) => c.ok === true || (c.id === "battery" && batteryTicked)) && IDLE_TICKS.every((k) => ticks.has(k));

  // Result (EC-64): warm idle samples, P or N.
  const idle = samples.current.filter(
    (s) => s.at > now - 15_000 && s.v.speed === 0 && s.v.rpm > 400 && s.v.rpm < 1000,
  );
  const rpm = median(idle.map((s) => s.v.rpm).filter((x) => x !== undefined));
  const timing = median(idle.map((s) => s.v.timing).filter((x) => x !== undefined));
  const within = (x: number | null, r: [number, number]) => (x === null ? null : x >= r[0] && x <= r[1]);
  const rpmOk = within(rpm, IDLE_RESULT.rpm);
  const timingOk = within(timing, IDLE_RESULT.timing);

  const mark = (ok: boolean | null) => (ok === null ? "—" : ok ? "✓" : "✗");

  return (
    <div className="panel learn">
      <h2>
        {L.procs[proc].title} <small className="muted">{L.source(PROCEDURES[proc].page)}</small>
      </h2>
      <p className="muted">{L.stepOf(idx + 1, steps.length)}</p>
      <div className={`learn-step ${step.kind}`}>
        <p className="learn-text">{L.steps[step.id]}</p>
        {left !== null && <div className="learn-count num">{left}</div>}
        {held !== null && <div className="learn-count num">{held}</div>}

        {step.kind === "offline" && connected && <p className="warn">{L.disconnectFirst}</p>}

        {step.kind === "conditions" && (
          <div className="learn-checks">
            {!live && <p className="warn">{L.needLive}</p>}
            {cond.map((c) => (
              <div key={c.id} className="learn-row">
                <span className={`mark ${c.ok === false ? "bad" : c.ok ? "good" : ""}`}>{mark(c.ok)}</span>
                <span>{L.cond[c.id as "ect" | "speed" | "battery"]}</span>
                <span className="num">{c.value !== undefined ? `${c.value.toFixed(c.id === "battery" ? 1 : 0)} ${c.unit}` : L.noData}</span>
                {c.id === "battery" && voltage === undefined && (
                  <label className="check">
                    <input type="checkbox" checked={ticks.has("battery")} onChange={() => toggle("battery")} />
                    {L.cond.batteryTick}
                  </label>
                )}
              </div>
            ))}
            {IDLE_TICKS.map((k) => (
              <label key={k} className="check learn-row">
                <input type="checkbox" checked={ticks.has(k)} onChange={() => toggle(k)} />
                {L.cond[k]}
              </label>
            ))}
          </div>
        )}

        {step.kind === "result" && (
          <div className="learn-checks">
            {!live && <p className="warn">{L.needLive}</p>}
            <div className="learn-row">
              <span className={`mark ${rpmOk === false ? "bad" : rpmOk ? "good" : ""}`}>{mark(rpmOk)}</span>
              <span>{L.result.rpm}</span>
              <span className="num">{rpm !== null ? `${Math.round(rpm)} ${u("rpm")}` : L.noData}</span>
            </div>
            <div className="learn-row">
              <span className={`mark ${timingOk === false ? "bad" : timingOk ? "good" : ""}`}>{mark(timingOk)}</span>
              <span>{L.result.timing}</span>
              <span className="num">{timing !== null ? `${timing.toFixed(1)}°` : L.noData}</span>
            </div>
            {rpmOk && timingOk && <p className="ok">{L.result.ok}</p>}
            {(rpmOk === false || timingOk === false) && <p className="warn">{L.result.bad}</p>}
          </div>
        )}
      </div>

      <div className="panel-bar">
        {(step.kind === "do" || step.kind === "offline" || step.kind === "conditions") && idx < steps.length - 1 && (
          <button
            className="primary"
            onClick={next}
            disabled={(step.kind === "offline" && connected) || (step.kind === "conditions" && !condOk)}
          >
            {L.next}
          </button>
        )}
        {step.kind === "wait" && endsAt === null && (
          <button className="primary" onClick={() => setEndsAt(Date.now() + (step.seconds ?? 0) * 1000)}>
            {L.did}
          </button>
        )}
        {step.kind === "hold" && (
          <button className="primary" onClick={next}>
            {L.milOn}
          </button>
        )}
        {idx === steps.length - 1 && (
          <button className="primary" onClick={() => choose(null)}>
            {L.finish}
          </button>
        )}
        <button className="secondary" onClick={() => choose(null)}>
          {L.abort}
        </button>
      </div>
    </div>
  );
}
