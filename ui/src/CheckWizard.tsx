// "Check the car": codes, then three short engine phases on live data, each against the manual,
// and one report at the end.

import { useEffect, useRef, useState } from "react";

import type { CodesInfo, Series } from "./api";
import { codeChecks, PHASES, phaseChecks, phaseData, type Check, type PhaseId } from "./check";
import type { Dict } from "./i18n";

export interface CheckResults {
  codes: Check[] | null;
  phases: Partial<Record<PhaseId, Check[]>>;
}

interface Props {
  t: Dict;
  /// Value ids the ECU reports.
  available: string[];
  codes: CodesInfo | null;
  reading: boolean;
  onReadCodes(): void;
  live: boolean;
  starting: boolean;
  onStart(ids: string[]): Promise<void>;
  onStop(): Promise<void>;
  history: Map<string, Series>;
  results: CheckResults;
  onResults(r: CheckResults): void;
  onReport(): void;
}

export function CheckRows({ t, rows }: { t: Dict; rows: Check[] }) {
  const C = t.check;
  return (
    <table className="tests-table check-table">
      <tbody>
        {rows.map((c) => (
          <tr key={c.name}>
            <td>{C.names[c.name] ?? c.name}</td>
            <td className="num">{c.name === "mil" ? (c.value === "on" ? C.milOn : C.milOff) : c.o2 ? C.o2Value(c.o2.per10.toFixed(1), c.o2.min.toFixed(2), c.o2.max.toFixed(2), c.o2.rate.toFixed(1)) : c.value}</td>
            <td className="num muted">{c.name === "mil" ? C.milOff : c.name.startsWith("o2") ? C.o2Ref : c.ref}</td>
            <td className="muted">{c.page || (c.name.startsWith("trim") ? C.ruleOfThumb : "")}</td>
            <td>
              <span className={`check-status ${c.status}`}>{C.status[c.status]}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function CheckWizard(p: Props) {
  const C = p.t.check;
  const [running, setRunning] = useState<PhaseId | null>(null);
  const phase = PHASES.find((x) => x.id === running) ?? null;
  const warmChecked = !!p.results.phases.idle;
  const data = phase && p.live ? phaseData(phase, p.history, phase.id !== "idle" && warmChecked) : null;

  // The phase ends by itself once enough time inside the conditions has been read.
  useEffect(() => {
    if (!phase || !data || data.good < phase.seconds) return;
    const checks = phaseChecks(phase, p.history, data);
    p.onResults({ ...p.results, phases: { ...p.results.phases, [phase.id]: checks } });
    setRunning(null);
    void p.onStop();
  });

  // Leaving the tab ends a phase that is still running: its live data would go on unseen.
  const runningRef = useRef<PhaseId | null>(null);
  runningRef.current = running;
  const stopRef = useRef(p.onStop);
  stopRef.current = p.onStop;
  useEffect(() => () => {
    if (runningRef.current) void stopRef.current();
  }, []);

  // Live data stopped from elsewhere: the phase is over without a result.
  useEffect(() => {
    if (running && !p.live && !p.starting) setRunning(null);
  }, [p.live, p.starting, running]);

  const start = async (id: PhaseId) => {
    const ph = PHASES.find((x) => x.id === id)!;
    if (p.live) await p.onStop();
    setRunning(id);
    await p.onStart(ph.ids.filter((x) => p.available.includes(x)));
  };

  const codesRows = p.codes ? codeChecks(p.codes) : null;
  useEffect(() => {
    if (codesRows && JSON.stringify(codesRows) !== JSON.stringify(p.results.codes)) p.onResults({ ...p.results, codes: codesRows });
  });

  const done = !!p.results.codes || Object.keys(p.results.phases).length > 0;

  return (
    <div className="panel car-check">
      <h2>{C.title}</h2>
      <p className="fine">{C.hint}</p>

      <div className="check-step">
        <h3>1. {C.codesTitle}</h3>
        <p className="fine">{C.codesHint}</p>
        <button className={`secondary${p.reading ? " busy" : ""}`} onClick={p.onReadCodes} disabled={p.reading || p.live}>
          {p.reading ? C.reading : C.readCodes}
        </button>
        {codesRows && <CheckRows t={p.t} rows={codesRows} />}
      </div>

      {PHASES.map((ph, i) => {
        const mine = running === ph.id;
        const res = p.results.phases[ph.id];
        const missing = ph.ids.filter((x) => !p.available.includes(x));
        return (
          <div className="check-step" key={ph.id}>
            <h3>
              {i + 2}. {C.phase[ph.id].title}
            </h3>
            <p className="fine">{C.phase[ph.id].how}</p>
            {missing.length > 0 && <p className="fine warn-text">{C.missing(missing.join(", "))}</p>}
            <div className="panel-bar">
              {mine ? (
                <button className="primary" onClick={() => void p.onStop()}>
                  {C.stop}
                </button>
              ) : (
                <button className={`primary${p.starting && mine ? " busy" : ""}`} onClick={() => void start(ph.id)} disabled={p.starting || (running !== null && !mine)}>
                  {res ? C.again : C.start}
                </button>
              )}
              {mine && data && (
                <>
                  <span className="check-progress">
                    <i style={{ width: `${Math.min(100, (data.good / ph.seconds) * 100)}%` }} />
                  </span>
                  <span className="num">
                    {Math.floor(data.good)} / {ph.seconds} {C.s}
                  </span>
                  {data.waiting && <span className="warn-text">{C.waiting[data.waiting]}</span>}
                </>
              )}
            </div>
            {res && <CheckRows t={p.t} rows={res} />}
          </div>
        );
      })}

      <div className="panel-bar">
        <button className="secondary" onClick={p.onReport} disabled={!done || running !== null}>
          {C.report}
        </button>
      </div>
      <p className="fine">{C.note}</p>
    </div>
  );
}
