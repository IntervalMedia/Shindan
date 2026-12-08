// A simple top view of the car from the AWD ECU's live data: four wheel speeds, the coupling current,
// throttle, brake and the ABS/VDC signal. Wheel positions from turns on the FX35 (2026-12-06); the
// wheel speed scale (U16 / 256 km/h) matched GPS on 2026-12-07, see docs/protocol.md §11.15.
import { useEffect, useRef, useState } from "react";
import { asUiError, backend, type UiError } from "./api";
import type { Dict } from "./i18n";

const WHEELS = { fr: 0x1202, fl: 0x1203, rr: 0x1204, rl: 0x1205 } as const;
type Wheel = keyof typeof WHEELS;
const CIDS = [0x1202, 0x1203, 0x1204, 0x1205, 0x1110, 0x1109, 0x1301, 0x1305];
/// A value older than this is not shown.
const STALE_MS = 5000;
/// A wheel this much faster or slower than the average of the four is marked.
const MARK = 0.05;
/// Full scale of the coupling bar, in amperes, not a torque share: TF-25 draws torque rising with
/// current but without numbers; TF-42 gives about 2.0 A under its LOCK test condition, the 2004–2007
/// FX manuals 0–2.4 A with the pedal pressed; 2.2 A is the most seen on the FX35.
const COUPLING_FULL_A = 2.5;
/// Rough estimate of the front share, asked for by the owner and always shown as an estimate: torque
/// grows in proportion to current (TF-25), about 2.0 A is the LOCK state (TF-42), and LOCK is direct
/// four-wheel drive, nominally 50:50 (TF-26). So share ≈ 50 % × current / 2.0 A, at most 50 %. It
/// ignores load: with little torque at the rear a small current may already lock the coupling.
const LOCK_A = 2.0;

type Sample = { data: number[]; at: number };

interface Props {
  t: Dict;
  onError(e: UiError | null): void;
  onRunning(r: boolean): void;
}

export function AwdView({ t, onError, onRunning }: Props) {
  const A = t.awdView;
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [record, setRecord] = useState(true);
  const [file, setFile] = useState<string | null>(null);
  const runningRef = useRef(false);
  const latest = useRef(new Map<number, Sample>());
  const [, setTick] = useState(0);

  useEffect(() => {
    const offs = [
      backend.onConsultSample((s) => {
        if (!runningRef.current) return;
        latest.current.set(s.cid, { data: s.data, at: Date.now() });
        setTick((n) => n + 1);
      }),
      backend.onConsultLiveEnded((e) => {
        if (!runningRef.current) return;
        runningRef.current = false;
        setRunning(false);
        setStopping(false);
        onRunning(false);
        if (e.error) onError(e.error);
      }),
    ];
    // Leaving the tab ends a run of this view.
    const tick = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => {
      offs.forEach((off) => off());
      window.clearInterval(tick);
      if (runningRef.current) void backend.consultLiveStop();
    };
  }, [onError, onRunning]);

  const start = async () => {
    if (starting) return;
    setStarting(true);
    onError(null);
    latest.current.clear();
    runningRef.current = true;
    try {
      setFile(await backend.consultLiveStart(CIDS.map((c) => c.toString(16).toUpperCase()), record, "awd"));
      setRunning(true);
      onRunning(true);
    } catch (e) {
      runningRef.current = false;
      onError(asUiError(e));
    } finally {
      setStarting(false);
    }
  };

  const stop = () => {
    setStopping(true);
    void backend.consultLiveStop();
  };

  const now = Date.now();
  const fresh = (cid: number) => {
    const s = latest.current.get(cid);
    return s && now - s.at < STALE_MS ? s.data : undefined;
  };
  const speed = (w: Wheel) => {
    const d = fresh(WHEELS[w]);
    return d && d.length >= 2 ? (d[0] * 256 + d[1]) / 256 : undefined;
  };
  const speeds = { fl: speed("fl"), fr: speed("fr"), rl: speed("rl"), rr: speed("rr") };
  const known = Object.values(speeds).filter((v): v is number => v !== undefined);
  const avg = known.length === 4 ? known.reduce((a, b) => a + b, 0) / 4 : undefined;
  const mark = (w: Wheel): "" | "fast" | "slow" => {
    const v = speeds[w];
    if (v === undefined || avg === undefined || avg < 5) return "";
    const d = (v - avg) / avg;
    return d > MARK ? "fast" : d < -MARK ? "slow" : "";
  };
  const etsRaw = fresh(0x1110);
  const ets = etsRaw ? etsRaw[0] * 0.02 : undefined;
  const thrRaw = fresh(0x1109);
  const throttle = thrRaw ? Math.min(100, thrRaw[0] / 2) : undefined;
  const b1301 = fresh(0x1301);
  const braking = b1301 && b1301.length >= 2 && b1301[1] & 0x10 ? !(b1301[0] & 0x10) : undefined;
  const b1305 = fresh(0x1305);
  const absVdc = b1305 && b1305.length >= 2 ? !!(b1305[0] & b1305[1] & 0x28) : undefined;

  const fmt = (v: number | undefined) => (v === undefined ? "—" : v.toFixed(0));
  const coupling = ets === undefined ? 0 : Math.min(1, ets / COUPLING_FULL_A);
  const engaged = ets !== undefined && ets >= 0.1;
  const front = ets === undefined ? undefined : Math.round(50 * Math.min(1, ets / LOCK_A));

  // Wheel geometry in the drawing (front at the top).
  const W = { fl: [103, 70], fr: [283, 70], rl: [103, 300], rr: [283, 300] } as const;
  const wheel = (w: Wheel) => {
    const [x, y] = W[w];
    const left = w === "fl" || w === "rl";
    return (
      <g key={w} className={`awd-wheel ${mark(w)}`}>
        <rect x={x} y={y} width={24} height={60} rx={6} />
        <text x={left ? x - 10 : x + 34} y={y + 26} textAnchor={left ? "end" : "start"} className="awd-speed num">
          {fmt(speeds[w])}
        </text>
        <text x={left ? x - 10 : x + 34} y={y + 42} textAnchor={left ? "end" : "start"} className="awd-unit">
          {A.kmh}
        </text>
        {mark(w) && (
          <text x={left ? x - 10 : x + 34} y={y + 58} textAnchor={left ? "end" : "start"} className="awd-unit awd-mark">
            {mark(w) === "fast" ? A.fast : A.slow}
          </text>
        )}
      </g>
    );
  };

  return (
    <div className="panel awd-view">
      <h2>{A.title}</h2>
      <p className="fine">{A.hint}</p>
      <div className="panel-bar">
        {running ? (
          <button className="primary" onClick={stop} disabled={stopping}>
            {stopping ? t.consultLive.stopping : t.consultLive.stop}
          </button>
        ) : (
          <button className={`primary${starting ? " busy" : ""}`} onClick={start} disabled={starting}>
            {starting ? t.consultLive.starting : t.consultLive.start}
          </button>
        )}
        <label className="check">
          <input type="checkbox" checked={record} disabled={running || starting} onChange={(e) => setRecord(e.target.checked)} />
          {t.consultLive.record}
        </label>
        {running && file && <span className="muted">{t.consultLive.file(file)}</span>}
      </div>

      <div className="awd-stage">
        <svg viewBox="0 0 410 420" className="awd-car" role="img" aria-label={A.title}>
          <text x="205" y="22" textAnchor="middle" className="awd-label">
            {A.front}
          </text>
          <rect x="137" y="40" width="136" height="350" rx="44" className="awd-body" />
          {/* Axles and the shaft to the front through the coupling. */}
          <path d="M127 100H283M127 330H283" className="awd-axle" />
          <path d="M205 100V330" className={`awd-shaft ${engaged ? "on" : ""}`} />
          <rect x="183" y="180" width="44" height="64" rx="6" className="awd-coupling" />
          <rect x="183" y={244 - 64 * coupling} width="44" height={64 * coupling} rx="6" className="awd-coupling-fill" />
          <text x="205" y="268" textAnchor="middle" className="awd-label">
            {A.coupling}
          </text>
          <text x="205" y="284" textAnchor="middle" className="awd-value num">
            {ets === undefined ? "—" : `${ets.toFixed(2)} ${A.amp}`}
          </text>
          {(Object.keys(W) as Wheel[]).map(wheel)}
          <text x="205" y="412" textAnchor="middle" className="awd-label">
            {A.rear}
          </text>
        </svg>

        <div className="awd-side">
          <div className="awd-big">
            <span className="num">{fmt(avg)}</span> <small>{A.kmh}</small>
            <div className="muted">{A.avg}</div>
          </div>
          <div className="awd-row">
            <span>{A.throttle}</span>
            <span className="awd-bar">
              <i style={{ width: `${throttle ?? 0}%` }} />
            </span>
            <span className="num">{throttle === undefined ? "—" : `${throttle.toFixed(0)} %`}</span>
          </div>
          <div className="awd-row">
            <span>{A.drive}</span>
            <b>{ets === undefined ? "—" : engaged ? A.driveAwd : A.driveRear}</b>
          </div>
          <div className="awd-row">
            <span>{A.split}</span>
            <span className="awd-bar awd-split">
              <i style={{ width: `${front ?? 0}%` }} />
            </span>
            <span className="num">{front === undefined ? "—" : `≈ ${front} : ${100 - front}`}</span>
            <span className="tag">{A.estimate}</span>
          </div>
          <div className="awd-flags">
            <span className={`awd-flag ${braking ? "on brake" : ""}`}>{A.brake}</span>
            <span className={`awd-flag ${absVdc ? "on warn" : ""}`}>{A.absVdc}</span>
          </div>
          <p className="fine">{A.note}</p>
          <p className="fine">{A.splitNote}</p>
        </div>
      </div>
    </div>
  );
}
