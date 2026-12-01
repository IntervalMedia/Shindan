import { useEffect, useState } from "react";

import { asUiError, backend, type LoadedRecording, type RecordingInfo, type UiError } from "./api";
import { Chart, type Lane } from "./Chart";
import { clock, ecuName } from "./format";
import { paramName, unitName, type Dict, type Lang } from "./i18n";

interface Props {
  t: Dict;
  lang: Lang;
}

function when(iso: string, lang: Lang): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(lang);
}

export function Recordings({ t, lang }: Props) {
  const [list, setList] = useState<RecordingInfo[]>([]);
  const [file, setFile] = useState<string | null>(null);
  const [rec, setRec] = useState<LoadedRecording | null>(null);
  const [view, setView] = useState<[number, number]>([0, 1]);
  const [error, setError] = useState<UiError | null>(null);
  const [bundle, setBundle] = useState<string | null>(null);
  const [packing, setPacking] = useState(false);

  const pack = async () => {
    setPacking(true);
    setError(null);
    try {
      setBundle(await backend.exportBundle());
    } catch (e) {
      setError(asUiError(e));
    } finally {
      setPacking(false);
    }
  };

  useEffect(() => {
    backend.listRecordings().then(setList, (e) => setError(asUiError(e)));
  }, []);

  useEffect(() => {
    if (!file) return;
    setRec(null);
    backend.loadRecording(file).then(
      (r) => {
        setRec(r);
        setView([0, Math.max(r.durationMs, 2000)]);
      },
      (e) => setError(asUiError(e)),
    );
  }, [file]);

  const lanes: Lane[] =
    rec?.series
      .filter((s) => !s.id.startsWith("fuel_sys"))
      .map((s) => ({ series: s, name: paramName(t, s.id), unit: unitName(t, s.unit) })) ?? [];

  return (
    <div className="recordings">
      <aside className="rec-list">
        <div className="rec-list-head">
          <h2>{t.recordings.title}</h2>
          <button className="link" onClick={() => backend.openFolder("recordings")}>
            {t.recordings.openFolder}
          </button>
          <button className="link" onClick={() => backend.openFolder("logs")}>
            {t.recordings.openLogs}
          </button>
        </div>
        <div className="bundle">
          <button className="secondary" onClick={pack} disabled={packing}>
            {t.recordings.bundle}
          </button>
          <p className="fine">{t.recordings.bundleHint}</p>
          {bundle && (
            <p className="fine">
              ✓ {bundle}{" "}
              <button className="link" onClick={() => backend.openFolder("bundles")}>
                {t.recordings.openFolder}
              </button>
            </p>
          )}
        </div>
        {list.length === 0 ? (
          <p className="empty">{t.recordings.empty}</p>
        ) : (
          <ul>
            {list.map((r) => (
              <li key={r.file}>
                <button className={file === r.file ? "active" : ""} onClick={() => setFile(r.file)}>
                  <span>{when(r.startedAt, lang)}</span>
                  <small className="muted">
                    {clock(r.durationMs)}
                    {r.simulated ? ` · ${t.recordings.simulated}` : ""}
                    {r.cutOff ? ` · ${t.recordings.cutOff}` : ""}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
      <section className="rec-view">
        {error && <p className="warn-text">{t.errors[error.kind] ?? t.errors.internal}: {error.message}</p>}
        {!rec ? (
          <p className="empty">{t.recordings.select}</p>
        ) : (
          <>
            <dl className="rec-meta">
              <dt>{t.recordings.started}</dt>
              <dd>{when(rec.header.startedAt, lang)}</dd>
              <dt>{t.recordings.duration}</dt>
              <dd className="num">{clock(rec.durationMs)}</dd>
              <dt>{t.recordings.source}</dt>
              <dd>
                {rec.header.simulated ? t.recordings.simulated : rec.header.source} · {t.protocols[rec.header.protocol]} ·{" "}
                {t.connected.ecu} {ecuName(rec.header.ecu)}
                {rec.header.vin ? ` · VIN ${rec.header.vin}` : ""}
              </dd>
              {rec.codes.map(([at, stored, pending]) => (
                <div key={at} className="rec-codes">
                  <dt>
                    {t.recordings.codesAt} <span className="num">{clock(at)}</span>
                  </dt>
                  <dd className="num">
                    {[...stored, ...pending.map((c) => `${c} (${t.recordings.pending})`)].join(", ") || t.codes.none}
                  </dd>
                </div>
              ))}
            </dl>
            {(rec.cutOff || rec.skippedLines > 0) && (
              <p className="fine">
                {rec.cutOff ? t.recordings.cutOff : ""}
                {rec.skippedLines > 0 ? ` · ${t.recordings.skipped}: ${rec.skippedLines}` : ""}
              </p>
            )}
            <p className="fine">{t.recordings.hint}</p>
            <Chart
              lanes={lanes}
              durationMs={rec.durationMs}
              marks={rec.marks.map(([at, text]) => ({ t: at, text }))}
              codeTimes={rec.codes.map(([at]) => at)}
              view={view}
              onView={setView}
            />
          </>
        )}
      </section>
    </div>
  );
}
