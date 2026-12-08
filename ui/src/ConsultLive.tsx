import { useEffect, useMemo, useRef, useState } from "react";
import { asUiError, backend, type UiError } from "./api";
import { DEFAULT_LIVE, expectedLength, hexBytes, hexCid, LIVE_CIDS, PRESETS, UNIT_CIDS, unitPresets, type CidInfo, type Unit } from "./consultCids";
import { OFFSETS, StallWatch, valueAt, type StallEvent } from "./stall";
import { TcmStats } from "./tcmStats";
import { TcmSummary } from "./TcmSummary";
import { unitName, type Dict, type Lang } from "./i18n";
import { localize } from "./cidLabels";
import { UnitCards } from "./UnitCards";

interface Props {
  t: Dict;
  lang: Lang;
  /// Research mode: the transmission and AWD ECUs can be read too (C-14).
  research: boolean;
  onError(e: UiError | null): void;
  /// Consult live data runs (the app keeps other commands off meanwhile).
  onRunning(r: boolean): void;
}

const SELECT_KEY = "shindan.consultLive";

function loadSelection(): number[] {
  try {
    const s = JSON.parse(localStorage.getItem(SELECT_KEY) ?? "null");
    if (Array.isArray(s)) return s.filter((x) => LIVE_CIDS.some((c) => c.cid === x));
  } catch {
    // default below
  }
  return DEFAULT_LIVE;
}

/// The decoded value; for an unknown CID the raw number, so a trend still shows; for 14xx the bytes.
/// An answer of the wrong length or a value that does not decode is "—".
function value(info: CidInfo, data: number[]): string {
  if (data.length !== expectedLength(info.cid)) return "—";
  if (info.hex) return hexBytes(data);
  const v = info.decode ? info.decode(data) : data.length >= 2 ? data[0] * 256 + data[1] : data[0];
  return Number.isFinite(v) ? v.toFixed(info.decode ? (info.digits ?? 0) : 0) : "—";
}

/// An unnamed value in decimal, as a lead: one byte as is, two bytes unsigned and, if negative, signed.
function decimal(d: number[]): string {
  if (d.length === 1) return `= ${d[0]}`;
  if (d.length !== 2) return "—";
  const u = d[0] * 256 + d[1];
  return u > 0x7fff ? `= ${u} / ${u - 0x10000}` : `= ${u}`;
}

export function ConsultLive({ t, lang, research, onError, onRunning }: Props) {
  const C = t.consultLive;
  const [unit, setUnit] = useState<Unit>("ecm");
  const [selections, setSelections] = useState<Record<Unit, number[]>>(() => ({
    ecm: loadSelection(),
    tcm: unitPresets("tcm").find((p) => p.id === "tcmTemp")?.cids ?? [],
    awd: UNIT_CIDS.awd.map((c) => c.cid),
    abs: unitPresets("abs").find((p) => p.id === "absStanding")?.cids ?? [],
  }));
  // The other units: named values in normal mode, everything they list in research mode (since 0.31.0).
  const list = useMemo(
    () => localize(UNIT_CIDS[unit], unit, lang).filter((c) => unit === "ecm" || research || c.status !== "raw"),
    [unit, lang, research],
  );
  const selected = selections[unit].filter((cid) => list.some((c) => c.cid === cid));
  // The ABS card is there only in research mode.
  useEffect(() => {
    if (!research && unit === "abs") setUnit("ecm");
  }, [research, unit]);
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState(false);
  // Samples count only while this view's own run is on, and the stall watch only for the engine.
  const runningRef = useRef(false);
  const unitRef = useRef<Unit>("ecm");
  const [stopping, setStopping] = useState(false);
  const [record, setRecord] = useState(true);
  const [file, setFile] = useState<string | null>(null);
  const latest = useRef(new Map<number, { t: number; data: number[]; at: number }>());
  const times = useRef<number[]>([]);
  const [, setTick] = useState(0);
  const [events, setEvents] = useState<StallEvent[]>([]);
  const watch = useRef<StallWatch | null>(null);
  const tcm = useRef(new TcmStats());
  const [tcmShown, setTcmShown] = useState(false);
  watch.current ??= new StallWatch((e) => {
    setEvents((list) => (list.includes(e) ? [...list] : [e, ...list]));
    if (!e.open && !e.file) {
      const name = `${stamp(e.at)} stall.csv`;
      backend
        .saveFile("stall", name, stallCsv(e), false)
        .then((f) => {
          e.file = f;
          setEvents((list) => [...list]);
        })
        .catch((err) => onError(asUiError(err)));
    }
  });

  useEffect(() => {
    const subs = [
      backend.onConsultSample((s) => {
        if (!runningRef.current) return;
        if (unitRef.current === "ecm") watch.current?.add(s);
        if (unitRef.current === "tcm") tcm.current.add(s.t, s.cid, s.data);
        latest.current.set(s.cid, { t: s.t, data: s.data, at: performance.now() });
        times.current.push(performance.now());
        if (times.current.length > 50) times.current.shift();
      }),
      backend.onConsultLiveEnded((e) => {
        runningRef.current = false;
        setRunning(false);
        setStopping(false);
        onRunning(false);
        watch.current?.end(!!e.error);
        if (e.error) onError(e.error);
      }),
    ];
    return () => subs.forEach((u) => u());
  }, [onError, onRunning]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setTick((n) => n + 1), 200);
    return () => clearInterval(id);
  }, [running]);


  const choose = (next: number[]) => {
    setSelections((all) => ({ ...all, [unit]: next }));
    if (unit !== "ecm") return;
    try {
      localStorage.setItem(SELECT_KEY, JSON.stringify(next));
    } catch {
      // not kept
    }
  };

  const toggle = (cid: number) =>
    choose(selected.includes(cid) ? selected.filter((x) => x !== cid) : [...selected, cid]);

  const start = async () => {
    // Waking the ECU takes a few seconds: one start at a time, and the button says so.
    if (starting) return;
    setStarting(true);
    onError(null);
    latest.current.clear();
    times.current = [];
    watch.current?.reset();
    tcm.current.reset();
    setTcmShown(unit === "tcm");
    try {
      const order = list.filter((c) => selected.includes(c.cid)).map((c) => hexCid(c.cid));
      unitRef.current = unit;
      runningRef.current = true;
      setFile(await backend.consultLiveStart(order, record, unit === "ecm" ? undefined : unit));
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

  const rate = (() => {
    const ts = times.current;
    if (!running || ts.length < 2) return null;
    return ((ts.length - 1) * 1000) / (ts[ts.length - 1] - ts[0]);
  })();
  const shown = list.filter((c) => selected.includes(c.cid));
  const presets =
    unit === "ecm"
      ? PRESETS
      : unitPresets(unit)
          .map((p) => ({ ...p, cids: p.cids.filter((cid) => list.some((c) => c.cid === cid)) }))
          .filter((p) => p.cids.length > 0);
  // A value older than three rounds of the list (at least 5 s) is not shown: the ECU stopped
  // answering that number, and an old value would read like a current one.
  const staleMs = Math.max(5000, (3 * shown.length * 1000) / Math.max(rate ?? 7, 1));
  const now = performance.now();

  return (
    <div className="panel consult-live">
      <h2>{C.title}</h2>
      <UnitCards units={research ? ["ecm", "tcm", "awd", "abs"] : ["ecm", "tcm", "awd"]} names={C.unitName} value={unit} disabled={running || starting} onPick={(u) => setUnit(u as Unit)} />
      {unit === "ecm" ? (
        <p className="fine">{C.hint}</p>
      ) : unit === "abs" ? (
        <p className="warn research-warn">{C.absWarn}</p>
      ) : (
        <p className={research ? "warn research-warn" : "fine"}>{research ? C.unitHint : C.unitHintNormal}</p>
      )}
      <div className="panel-bar">
        {running ? (
          <button className="primary" onClick={stop} disabled={stopping}>
            {stopping ? C.stopping : C.stop}
          </button>
        ) : (
          <button className={`primary${starting ? " busy" : ""}`} onClick={start} disabled={selected.length === 0 || starting}>
            {starting ? C.starting : C.start}
          </button>
        )}
        <label className="check">
          <input type="checkbox" checked={record} disabled={running} onChange={(e) => setRecord(e.target.checked)} />
          {C.record}
        </label>
        {rate !== null && <span className="muted num">{C.rate(rate.toFixed(1))}</span>}
        {running && file && <span className="muted">{C.file(file)}</span>}
      </div>

      <div className="tiles">
        {shown.map((c) => {
          const s = latest.current.get(c.cid);
          const old = !!s && running && now - s.at > staleMs;
          return (
            <div key={c.cid} className={`tile cid-${c.status}${c.switches ? " switch-tile" : ""}`}>
              <div className="tile-head">
                <span className="tile-name" title={[c.name, c.dm, c.ref].filter(Boolean).join(" — ")}>
                  {c.name}
                </span>
                {!confirmed(c) && <span className="tag">{C.status[c.status]}</span>}
              </div>
              {c.switches ? (
                <Switches names={c.switches} seen={c.seen} data={old ? undefined : s?.data} bit={C.bit} />
              ) : (
                <span className="tile-value">
                  <b className={`num${c.hex ? " bits" : ""}`}>{s && !old ? value(c, s.data) : "—"}</b>
                  {c.unit && <small>{unitName(t, c.unit)}</small>}
                </span>
              )}
              <span className="tile-ref num" title={c.ref}>
                {c.hex && c.name === hexCid(c.cid) ? (s ? decimal(s.data) : "—") : `${hexCid(c.cid)}: ${s ? hexBytes(s.data) : "—"}`}
                {c.dm ? ` · ${c.dm}` : ""}
                {c.ref ? ` · ${c.ref}` : ""}
              </span>
            </div>
          );
        })}
      </div>

      {tcmShown && unit === "tcm" && tcm.current.samples > 0 && <TcmSummary t={t} s={tcm.current} />}

      {events.length > 0 && (
        <div className="stalls">
          <h3>{C.stall.title}</h3>
          {events.map((e) => (
            <StallView key={e.at.getTime()} e={e} t={t} lang={lang} />
          ))}
          <p className="fine">{C.stall.note}</p>
        </div>
      )}

      <details className="advanced" open={!running}>
        <summary>{C.choose(selected.length)}</summary>
        <div className="panel-bar">
          <span className="muted">{C.presets}</span>
          {presets.map((p) => (
            <button key={p.id} className="secondary" disabled={running} onClick={() => choose(p.cids)} title={C.presetHint[p.id]}>
              {C.presetName[p.id] ?? p.id}
            </button>
          ))}
        </div>
        <div className="cid-pick">
          {list.map((c) => (
            <label key={c.cid} className="check">
              <input type="checkbox" checked={selected.includes(c.cid)} disabled={running} onChange={() => toggle(c.cid)} />
              <span className="num">{hexCid(c.cid)}</span>{c.name !== hexCid(c.cid) ? ` ${c.name}` : ""}
            </label>
          ))}
        </div>
        <p className="fine">{C.speedHint}</p>
      </details>
      <p className="fine">{C.note}</p>
    </div>
  );
}

/// Checked on the FX35: no mark. A switch group counts once every named bit has been seen to change.
function confirmed(c: CidInfo): boolean {
  if (c.status === "checked") return true;
  const named = Object.keys(c.switches ?? {}).map(Number);
  return named.length > 0 && named.every((n) => c.seen?.includes(n));
}

/// 13xx: A = states, B = the bits the ECM supports. Only supported bits are shown; before the first
/// answer, the named ones. A named bit not yet seen on the FX35 carries "?".
function Switches({ names, seen, data, bit }: { names: Record<number, string>; seen?: number[]; data?: number[]; bit: (n: number) => string }) {
  const [a, b] = data && data.length === 2 ? data : [undefined, undefined];
  const shown = [0, 1, 2, 3, 4, 5, 6, 7].filter((n) => (b === undefined ? n in names : (b >> n) & 1));
  return (
    <ul className="switches">
      {shown.map((n) => {
        const on = a !== undefined ? (a >> n) & 1 : null;
        return (
          <li key={n} className={on ? "on" : ""}>
            <i>{on === null ? "·" : on ? "1" : "0"}</i>
            {n in names ? (seen?.includes(n) ? names[n] : `${names[n].replace(/\?$/, "")}?`) : bit(n)}
          </li>
        );
      })}
    </ul>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");
const stamp = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;

const infoOf = (cid: number) => LIVE_CIDS.find((c) => c.cid === cid);

/// The event as CSV: time relative to the stall, the bytes and, where a formula is known, the value.
function stallCsv(e: StallEvent): string {
  const lines = ["t_ms;cid;data;value"];
  for (const s of [...e.samples].sort((a, b) => a.t - b.t)) {
    const info = infoOf(s.cid);
    const v = info && !info.switches && !info.hex ? value(info, s.data) : "";
    lines.push(`${s.t - e.t};${hexCid(s.cid)};${hexBytes(s.data)};${v === "—" ? "" : v}`);
  }
  return lines.join("\r\n") + "\r\n";
}

function StallView({ e, t, lang }: { e: StallEvent; t: Dict; lang: Lang }) {
  const S = t.consultLive.stall;
  const cids = localize(LIVE_CIDS, "ecm", lang).filter((c) => e.samples.some((s) => s.cid === c.cid));
  const cell = (c: CidInfo, off: number) => {
    const s = valueAt(e, c.cid, e.t + off);
    if (!s) return "—";
    return c.switches || c.hex ? hexBytes(s.data) : value(c, s.data);
  };
  return (
    <div className="stall">
      <p>
        <b>{e.at.toLocaleTimeString()}</b> · {S.reason[e.reason]} · {e.open ? S.collecting : e.file ? S.saved(e.file) : S.saving}
      </p>
      <table className="tests-table">
        <thead>
          <tr>
            <th>{S.param}</th>
            {OFFSETS.map((o) => (
              <th key={o} className="num">
                {o === 0 ? S.zero : `${o > 0 ? "+" : "−"}${Math.abs(o) / 1000} ${S.s}`}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cids.map((c) => (
            <tr key={c.cid}>
              <td>
                {c.name} <small className="muted">{unitName(t, c.unit)}</small>
              </td>
              {OFFSETS.map((o) => (
                <td key={o} className="num">
                  {cell(c, o)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
