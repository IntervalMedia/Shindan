// Consult II probe (docs/protocol.md §11): data sets (C-1…C-6) and the CIDs the engine ECU lists in
// its bitmaps (C-11). It records what the ECU answers in a report.

import { useEffect, useState } from "react";

import { asUiError, backend, type ProbeInfo, type UiError } from "./api";
import type { Dict } from "./i18n";

type Kind = ProbeInfo["kind"];
const UNITS = ["tcm", "abs", "awd"] as const;

interface Props {
  t: Dict;
  live: boolean;
  onError(e: UiError | null): void;
}

export function Consult({ t, live, onError }: Props) {
  const [running, setRunning] = useState<Kind | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<ProbeInfo | null>(null);
  const [stopping, setStopping] = useState(false);

  useEffect(() => backend.onProbeProgress(setProgress), []);

  const run = async (kind: Kind) => {
    onError(null);
    setResult(null);
    setProgress(null);
    setStopping(false);
    setRunning(kind);
    try {
      setResult(await backend.consultProbe(kind));
    } catch (e) {
      onError(asUiError(e));
    } finally {
      setRunning(null);
      setStopping(false);
    }
  };

  const stop = () => {
    setStopping(true);
    void backend.consultStop();
  };

  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  return (
    <div className="panel consult">
      <h2>{t.consult.title}</h2>
      <p>{t.consult.intro}</p>
      <ul className="consult-steps">
        {t.consult.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
      <p className="fine">{t.consult.safe}</p>
      <div className="panel-bar">
        <button className="primary" onClick={() => run("short")} disabled={!!running || live}>
          {running === "short" ? t.consult.running : t.consult.run}
        </button>
        <button className="secondary" onClick={() => run("bitmaps")} disabled={!!running || live} title={t.consult.bitmapsHint}>
          {running === "bitmaps" ? t.consult.running : t.consult.runBitmaps}
        </button>
        {UNITS.map((u) => (
          <button key={u} className="secondary" onClick={() => run(u)} disabled={!!running || live} title={`${t.consult.units[u].hint} ${t.consult.unitRule}`}>
            {running === u ? t.consult.running : t.consult.units[u].run}
          </button>
        ))}
        {live && <span className="muted">{t.consult.stopLive}</span>}
        {running && (
          <span className="consult-progress">
            <span className="bar">
              <i style={{ width: `${pct}%` }} />
            </span>
            <span className="num muted">
              {stopping ? t.consult.stopping : progress ? `${progress.done} / ${progress.total}` : t.consult.waking}
            </span>
            <button className="secondary" onClick={stop} disabled={stopping}>
              {t.consult.stop}
            </button>
          </span>
        )}
      </div>
      {result && (
        <div className={`consult-result ${result.answered ? "ok" : ""}`} role="status">
          <b>
            {!result.answered
              ? result.kind in t.consult.units
                ? t.consult.silentUnit(t.consult.units[result.kind].name, t.consult.units[result.kind].addr)
                : t.consult.silent
              : result.kind in t.consult.units
                ? t.consult.answeredUnit(t.consult.units[result.kind].name, result.ecuId, result.listed, result.cids)
                : result.kind !== "short"
                ? t.consult.answeredCids(result.ecuId, result.listed, result.cids)
                : t.consult.answered(result.ecuId, result.localIds)}
          </b>
          {result.restarts.length > 0 && <p className="warn">{t.consult.restarts(result.restarts.join(", "))}</p>}
          {result.end === "stopped" && <p>{t.consult.endStopped(result.lastCid)}</p>}
          {result.end === "ecu-silent" && <p className="warn">{t.consult.endSilent(result.lastCid)}</p>}
          {result.end === "port" && <p className="warn">{t.consult.endPort}</p>}
          <p>{t.consult.saved(result.file)}</p>
          <button className="link" onClick={() => backend.openFolder("consult")}>
            {t.consult.openFolder}
          </button>
        </div>
      )}
    </div>
  );
}
