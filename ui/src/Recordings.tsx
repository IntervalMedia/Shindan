import { Analysis } from "./Analysis";
import { recordingCsv } from "./report";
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
  const [query, setQuery] = useState("");
  const [confirm, setConfirm] = useState<"delete" | "trim" | null>(null);
  const [done, setDone] = useState<string | null>(null);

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

  const refresh = () => backend.listRecordings().then(setList, (e) => setError(asUiError(e)));
  useEffect(() => {
    void refresh();
  }, []);

  useEffect(() => {
    setConfirm(null);
    setDone(null);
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

  // All words must match: date, time, file name or VIN.
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = list.filter((r) => {
    if (words.length === 0) return true;
    const hay = [r.file, when(r.startedAt, lang), r.vin ?? ""].join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  });

  const remove = async () => {
    if (!file) return;
    setError(null);
    try {
      await backend.deleteRecording(file);
      setFile(null);
      setRec(null);
      await refresh();
    } catch (e) {
      setError(asUiError(e));
    }
  };

  const trim = async () => {
    if (!file) return;
    setError(null);
    try {
      await backend.trimRecording(file, Math.round(view[0]), Math.round(view[1]));
      const r = await backend.loadRecording(file);
      setRec(r);
      setView([0, Math.max(r.durationMs, 2000)]);
      setConfirm(null);
      setDone(t.recordings.trimmed);
      await refresh();
    } catch (e) {
      setError(asUiError(e));
    }
  };
  const exportCsv = async () => {
    if (!file || !rec) return;
    setError(null);
    try {
      const name = await backend.saveFile("csv", file.replace(/\.[^.]+$/, "") + ".csv", recordingCsv(t, rec.series), false);
      setDone(t.recordings.csvSaved(name));
    } catch (e) {
      setError(asUiError(e));
    }
  };

  const trimmable = rec ? view[0] > 500 || view[1] < rec.durationMs - 500 : false;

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
        {list.length > 0 && (
          <input className="rec-search" type="search" value={query} placeholder={t.recordings.search} onChange={(e) => setQuery(e.target.value)} />
        )}
        {list.length === 0 ? (
          <p className="empty">{t.recordings.empty}</p>
        ) : shown.length === 0 ? (
          <p className="empty">{t.recordings.nothingFound}</p>
        ) : (
          <ul>
            {shown.map((r) => (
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
            <div className="rec-actions">
              <button
                className="secondary small"
                onClick={() => setConfirm(confirm === "trim" ? null : "trim")}
                disabled={!trimmable}
                title={trimmable ? undefined : t.recordings.trimHint}
              >
                {t.recordings.trim}
              </button>
              <button className="secondary small" onClick={exportCsv}>
                {t.recordings.csv}
              </button>
              <button className="secondary small danger" onClick={() => setConfirm(confirm === "delete" ? null : "delete")}>
                {t.recordings.delete}
              </button>
            </div>
            {confirm === "delete" && (
              <div className="rec-confirm">
                <span>{t.recordings.deleteConfirm}</span>
                <button className="primary small danger" onClick={remove}>
                  {t.recordings.delete}
                </button>
                <button className="link" onClick={() => setConfirm(null)}>
                  {t.recordings.cancel}
                </button>
              </div>
            )}
            {confirm === "trim" && (
              <div className="rec-confirm">
                <span>{t.recordings.trimConfirm(clock(view[0]), clock(view[1]))}</span>
                <button className="primary small" onClick={trim}>
                  {t.recordings.trim}
                </button>
                <button className="link" onClick={() => setConfirm(null)}>
                  {t.recordings.cancel}
                </button>
              </div>
            )}
            {done && <p className="fine">✓ {done}</p>}
            <p className="fine">{t.recordings.hint}</p>
            <Chart
              lanes={lanes}
              durationMs={rec.durationMs}
              marks={[
                ...rec.marks.map(([at, text]) => ({ t: at, text })),
                ...rec.events.map(([at, kind]) => ({ t: at, text: t.recordings.events[kind] ?? kind })),
              ].sort((a, b) => a.t - b.t)}
              codeTimes={rec.codes.map(([at]) => at)}
              view={view}
              onView={setView}
              laneHeight={96}
              nav={t.chart}
            />
            <h2 className="label">{t.analysis.title}</h2>
            <Analysis t={t} series={rec.series} />
          </>
        )}
      </section>
    </div>
  );
}
