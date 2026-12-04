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
  const [running, setRunning] = useState<"short" | "cids" | "define" | "cids4" | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<ProbeInfo | null>(null);
  const [from, setFrom] = useState("1000");
  const [stopping, setStopping] = useState(false);
  const fromOk = /^(1[0-5])[0-9a-f]{2}$/i.test(from.trim());

  useEffect(() => backend.onProbeProgress(setProgress), []);

  const run = async (kind: "short" | "cids" | "define" | "cids4", start = from) => {
    onError(null);
    setResult(null);
    setProgress(null);
    setStopping(false);
    setRunning(kind);
    try {
      setResult(await backend.consultProbe(kind, kind === "short" ? undefined : start.trim()));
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

  // The next number after an interrupted number probe, if any is left.
  const next = (() => {
    if (!result?.lastCid || result.end === "complete") return null;
    const x = parseInt(result.lastCid, 16) + 1;
    return x <= 0x15ff ? x.toString(16).toUpperCase() : null;
  })();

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
        <button className="secondary" onClick={() => run("cids")} disabled={!!running || live || !fromOk} title={t.consult.cidHint}>
          {running === "cids" ? t.consult.running : t.consult.runCids}
        </button>
        <button className="secondary" onClick={() => run("define")} disabled={!!running || live || !fromOk} title={t.consult.defineHint}>
          {running === "define" ? t.consult.running : t.consult.runDefine}
        </button>
        <button className="secondary" onClick={() => run("cids4")} disabled={!!running || live || !fromOk} title={t.consult.cids4Hint}>
          {running === "cids4" ? t.consult.running : t.consult.runCids4}
        </button>
        <label className="consult-from" title={t.consult.fromHint}>
          {t.consult.from}
          <input
            value={from}
            maxLength={4}
            spellCheck={false}
            disabled={!!running}
            aria-invalid={!fromOk}
            onChange={(e) => setFrom(e.target.value.toUpperCase())}
          />
        </label>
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
              ? t.consult.silent
              : result.kind !== "short"
                ? t.consult.answeredCids(result.ecuId, result.cids)
                : t.consult.answered(result.ecuId, result.localIds)}
          </b>
          {result.restarts.length > 0 && <p className="warn">{t.consult.restarts(result.restarts.join(", "))}</p>}
          {result.end === "stopped" && <p>{t.consult.endStopped(result.lastCid)}</p>}
          {result.end === "ecu-silent" && <p className="warn">{t.consult.endSilent(result.lastCid)}</p>}
          {result.end === "port" && <p className="warn">{t.consult.endPort}</p>}
          <p>{t.consult.saved(result.file)}</p>
          {next && result.kind !== "short" && (
            <button
              className="secondary"
              disabled={!!running || live}
              onClick={() => {
                setFrom(next);
                void run(result.kind, next);
              }}
            >
              {t.consult.continueFrom(next)}
            </button>
          )}
          <button className="link" onClick={() => backend.openFolder("consult")}>
            {t.consult.openFolder}
          </button>
        </div>
      )}
    </div>
  );
}
