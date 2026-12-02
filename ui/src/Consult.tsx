// Consult II, stage 3: the read-only probe of docs/protocol.md §11. It records what the engine ECU
// answers; nothing it finds is shown as a named value until matched against OBD or the manual.

import { useEffect, useState } from "react";

import { asUiError, backend, type ProbeInfo, type UiError } from "./api";
import type { Dict } from "./i18n";

interface Props {
  t: Dict;
  live: boolean;
  onError(e: UiError | null): void;
}

export function Consult({ t, live, onError }: Props) {
  const [running, setRunning] = useState<"short" | "cids" | "define" | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<ProbeInfo | null>(null);

  useEffect(() => backend.onProbeProgress(setProgress), []);

  const run = async (kind: "short" | "cids" | "define") => {
    onError(null);
    setResult(null);
    setProgress(null);
    setRunning(kind);
    try {
      setResult(await backend.consultProbe(kind));
    } catch (e) {
      onError(asUiError(e));
    } finally {
      setRunning(null);
    }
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
        <button className="secondary" onClick={() => run("cids")} disabled={!!running || live} title={t.consult.cidHint}>
          {running === "cids" ? t.consult.running : t.consult.runCids}
        </button>
        <button className="secondary" onClick={() => run("define")} disabled={!!running || live} title={t.consult.defineHint}>
          {running === "define" ? t.consult.running : t.consult.runDefine}
        </button>
        {live && <span className="muted">{t.consult.stopLive}</span>}
        {running && (
          <span className="consult-progress">
            <span className="bar">
              <i style={{ width: `${pct}%` }} />
            </span>
            <span className="num muted">{progress ? `${progress.done} / ${progress.total}` : t.consult.waking}</span>
          </span>
        )}
      </div>
      {result && (
        <div className={`consult-result ${result.answered ? "ok" : ""}`} role="status">
          <b>
            {!result.answered
              ? t.consult.silent
              : result.file.includes("CID") || result.file.includes(" AC")
                ? t.consult.answeredCids(result.ecuId, result.cids)
                : t.consult.answered(result.ecuId, result.localIds)}
          </b>
          <p>{t.consult.saved(result.file)}</p>
          <button className="link" onClick={() => backend.openFolder("consult")}>
            {t.consult.openFolder}
          </button>
        </div>
      )}
    </div>
  );
}
