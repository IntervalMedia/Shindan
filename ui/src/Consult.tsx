// Consult II probe (docs/protocol.md §11): data sets (C-1…C-6) and the CIDs the engine ECU lists in
// its bitmaps (C-11). It records what the ECU answers in a report.

import { useEffect, useState } from "react";

import { asUiError, backend, type ProbeInfo, type UiError, type UnitCodes } from "./api";
import { codeTitle } from "./dtcTitles";
import type { Dict, Lang } from "./i18n";
import { nissanTitle } from "./nissanCodes";
import { unitCodeTitle } from "./unitCodes";

type Kind = ProbeInfo["kind"];
const UNITS = ["tcm", "abs", "awd"] as const;

interface Props {
  t: Dict;
  lang: Lang;
  live: boolean;
  /// Research mode: the full sweeps and live data from the other units (docs/protocol.md §11.12).
  research: boolean;
  onResearch(r: boolean): void;
  onError(e: UiError | null): void;
}

const CODE_UNITS = ["ecm", "tcm", "awd", "abs"] as const;
type CodeUnit = (typeof CODE_UNITS)[number];

export function Consult({ t, lang, live, research, onResearch: setResearch, onError }: Props) {
  const [running, setRunning] = useState<Kind | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<ProbeInfo | null>(null);
  const [stopping, setStopping] = useState(false);
  const full = (k: "short" | (typeof UNITS)[number]): Kind => (research ? (`${k}-full` as Kind) : k);
  const base = (k: Kind) => k.replace("-full", "") as "short" | "bitmaps" | (typeof UNITS)[number];

  useEffect(() => backend.onProbeProgress(setProgress), []);

  // C-16: one A3 per press, one ECU at a time.
  const [reading, setReading] = useState<CodeUnit | null>(null);
  const [codes, setCodes] = useState<{ unit: CodeUnit; r: UnitCodes } | null>(null);
  const readCodes = async (unit: CodeUnit) => {
    if (reading) return;
    onError(null);
    setCodes(null);
    setReading(unit);
    try {
      setCodes({ unit, r: await backend.consultCodes(unit) });
    } catch (e) {
      onError(asUiError(e));
    } finally {
      setReading(null);
    }
  };
  const titleOf = (unit: CodeUnit, code: string): string => {
    if (unit === "ecm") {
      const n = nissanTitle(code, lang);
      if (n) return `${n.title} (${n.page})`;
      return codeTitle(code, lang).title ?? t.consult.codesUnknown;
    }
    const x = unitCodeTitle(unit, code, lang);
    return x ? `${x.title} (${x.page})` : t.consult.codesUnknown;
  };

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
      <label className="check research-toggle">
        <input type="checkbox" checked={research} disabled={!!running} onChange={(e) => setResearch(e.target.checked)} />
        <b>{t.consult.research}</b>
      </label>
      {research && <p className="warn research-warn">{t.consult.researchWarn}</p>}
      <div className="panel-bar">
        <button className="primary" onClick={() => run(full("short"))} disabled={!!running || live} title={research ? t.consult.shortFullHint : t.consult.shortHint}>
          {running && base(running) === "short" ? t.consult.running : research ? t.consult.runFull : t.consult.run}
        </button>
        <button className="secondary" onClick={() => run("bitmaps")} disabled={!!running || live} title={t.consult.bitmapsHint}>
          {running === "bitmaps" ? t.consult.running : t.consult.runBitmaps}
        </button>
        {UNITS.map((u) => (
          <button key={u} className="secondary" onClick={() => run(full(u))} disabled={!!running || live} title={`${t.consult.units[u].hint} ${research ? t.consult.unitFull : t.consult.unitBitmaps} ${t.consult.unitRule}`}>
            {running && base(running) === u ? t.consult.running : `${t.consult.units[u].run}${research ? " +" : ""}`}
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
      {research && (
        <div className="consult-codes">
          <h3>{t.consult.codesTitle}</h3>
          <p className="fine">{t.consult.codesHint}</p>
          <div className="panel-bar">
            {CODE_UNITS.map((u) => (
              <button
                key={u}
                className={`secondary${reading === u ? " busy" : ""}`}
                onClick={() => void readCodes(u)}
                disabled={!!running || live || !!reading}
              >
                {reading === u ? t.consult.codesReading : t.consult.codesUnit[u]}
              </button>
            ))}
          </div>
          {codes && (
            <div className={`consult-result ${codes.r.codes ? "ok" : ""}`} role="status">
              <b>
                {(() => {
                  const name = t.consult.codesUnit[codes.unit];
                  const r = codes.r;
                  if (!r.answered) return t.consult.codesSilent(name);
                  if (r.refused !== null) return t.consult.codesRefused(name, r.refused.toString(16).toUpperCase().padStart(2, "0"));
                  if (!r.codes) return r.raw ? t.consult.codesRaw(name, r.raw) : t.consult.codesNoA3(name);
                  return r.codes.length === 0 ? t.consult.codesNone(name) : t.consult.codesFound(name, r.codes.length);
                })()}
              </b>
              {codes.r.codes && codes.r.codes.length > 0 && (
                <ul>
                  {codes.r.codes.map((c, i) => (
                    <li key={i}>
                      <b className="num">{c.code}</b> — {titleOf(codes.unit, c.code)} <small className="muted num">{c.bytes}</small>
                    </li>
                  ))}
                </ul>
              )}
              {codes.unit === "ecm" && codes.r.answered && <p>{t.consult.codesObd(
                    codes.r.obd
                      .map((o) => o.replace("(pending)", `(${t.consult.codesPending})`).replace("(confirmed)", `(${t.consult.codesConfirmed})`))
                      .join(", "),
                  )}</p>}
              <p>{t.consult.saved(codes.r.report)}</p>
            </div>
          )}
        </div>
      )}
      {result && (
        <div className={`consult-result ${result.answered ? "ok" : ""}`} role="status">
          <b>
            {!result.answered
              ? base(result.kind) in t.consult.units
                ? t.consult.silentUnit(t.consult.units[base(result.kind)].name, t.consult.units[base(result.kind)].addr)
                : t.consult.silent
              : base(result.kind) in t.consult.units
                ? t.consult.answeredUnit(t.consult.units[base(result.kind)].name, result.ecuId, result.listed, result.cids)
                : base(result.kind) !== "short"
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
