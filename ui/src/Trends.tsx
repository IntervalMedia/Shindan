// Long live charts: a few parameters with minutes of history at once, optionally over a past
// recording drawn in grey.

import { useEffect, useState } from "react";

import { asUiError, backend, type LoadedRecording, type ParamInfo, type RecordingInfo, type Series, type UiError } from "./api";
import { Chart, type Lane } from "./Chart";
import { paramName, unitName } from "./i18n";
import { LiveBar, type LiveBarProps } from "./Live";

/// How much live history the app keeps for these charts.
export const LONG_HISTORY_MS = 15 * 60_000;
const WINDOWS = [1, 5, 10, 15];
const MAX = 6;
const PICK_KEY = "shindan.trendParams";
const WINDOW_KEY = "shindan.trendWindow";
const PAIRS_KEY = "shindan.trendPairs";
const DEFAULT_PICK = ["rpm", "ect", "stft1", "stft2", "o2_b1s1", "o2_b2s1"];

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable: the choice lasts until the program closes.
  }
}

interface Props extends LiveBarProps {
  /// Parameters being polled (chosen on the live data tab).
  params: ParamInfo[];
  history: Map<string, Series>;
  marks: { t: number; text: string }[];
  onError(e: UiError): void;
}

export function Trends(props: Props) {
  const { t, params, history, now, marks } = props;
  const chartable = params.filter((p) => !p.id.startsWith("fuel_sys"));
  const [pick, setPick] = useState<string[]>(() => load(PICK_KEY, DEFAULT_PICK));
  const [win, setWin] = useState<number>(() => load(WINDOW_KEY, 5));
  const [pairs, setPairs] = useState<boolean>(() => load(PAIRS_KEY, false));
  // Set when the user drags or zooms: the view stays put until "back to now".
  const [frozen, setFrozen] = useState<[number, number] | null>(null);

  // Reference: a past recording drawn in grey under the live lines.
  const [recordings, setRecordings] = useState<RecordingInfo[]>([]);
  const [refFile, setRefFile] = useState("");
  const [ref, setRef] = useState<LoadedRecording | null>(null);
  const [align, setAlign] = useState(""); // "" = start to start, otherwise a mark's text
  useEffect(() => {
    backend.listRecordings().then(setRecordings, () => undefined);
  }, []);
  useEffect(() => {
    setRef(null);
    setAlign("");
    if (!refFile) return;
    backend.loadRecording(refFile).then(setRef, (e) => props.onError(asUiError(e)));
  }, [refFile]); // eslint-disable-line react-hooks/exhaustive-deps
  const refMarks = ref ? [...new Set(ref.marks.map(([, text]) => text))] : [];
  // Shift that puts the reference's chosen mark on the latest live mark with the same text.
  const liveAnchor = align ? [...marks].reverse().find((m) => m.text === align) : undefined;
  const refAnchor = align ? ref?.marks.find(([, text]) => text === align) : undefined;
  const shift = liveAnchor && refAnchor ? liveAnchor.t - refAnchor[0] : 0;
  const refSeries = (id: string): Series | undefined => {
    const s = ref?.series.find((x) => x.id === id);
    return s && shift ? { ...s, t: s.t.map((x) => x + shift) } : s;
  };

  const chosen = pick.filter((id) => chartable.some((p) => p.id === id)).slice(0, MAX);
  const toggle = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id].slice(-MAX);
    setPick(next);
    save(PICK_KEY, next);
  };
  const chooseWindow = (m: number) => {
    setWin(m);
    save(WINDOW_KEY, m);
    setFrozen(null);
  };

  const winMs = win * 60_000;
  const duration = Math.max(now, 2000);
  // "Now" stays at the right edge. Until there is a full window of history, the charts show what
  // there is across the whole width.
  const first = Math.min(now, ...[...history.values()].map((s) => s.t[0] ?? now));
  const view: [number, number] = frozen ?? [Math.max(now - winMs, Math.min(first, now - 10_000)), Math.max(now, 2000)];
  const unitOf = (id: string) => unitName(t, chartable.find((x) => x.id === id)?.unit ?? "");
  const seriesOf = (id: string): Series => history.get(id) ?? { id, unit: "", t: [], v: [] };
  const lanes: Lane[] = [];
  for (let i = 0; i < chosen.length; i += pairs ? 2 : 1) {
    const id = chosen[i];
    const lane: Lane = { series: seriesOf(id), compare: refSeries(id), name: paramName(t, id), unit: unitOf(id) };
    const id2 = pairs ? chosen[i + 1] : undefined;
    if (id2) lane.second = { series: seriesOf(id2), compare: refSeries(id2), name: paramName(t, id2), unit: unitOf(id2) };
    lanes.push(lane);
  }
  // Tall enough to read; with many charts the page scrolls.
  const laneHeight = lanes.length <= 2 ? 220 : 150;
  const started = history.size > 0;

  return (
    <div className="trends">
      <LiveBar {...props} />

      <div className="trend-controls">
        <div className="seg" role="group" aria-label={t.trends.window}>
          <span>{t.trends.window}</span>
          {WINDOWS.map((m) => (
            <button key={m} className={m === win && !frozen ? "on" : ""} onClick={() => chooseWindow(m)}>
              {t.trends.min(m)}
            </button>
          ))}
        </div>
        {frozen && (
          <span className="trend-paused">
            {t.trends.paused}{" "}
            <button className="link" onClick={() => setFrozen(null)}>
              {t.trends.follow}
            </button>
          </span>
        )}
      </div>

      {chartable.length === 0 ? (
        <p className="empty">{t.trends.nothingPolled}</p>
      ) : (
        <details className="trend-pick" open={chosen.length === 0 || undefined}>
          <summary>
            <span>{t.trends.pick}:</span> <b>{chosen.map((id) => paramName(t, id)).join(", ") || "—"}</b> <em>{t.trends.change}</em>
          </summary>
          <div className="chips">
            {chartable.map((p) => (
              <button key={p.id} className={chosen.includes(p.id) ? "chip on" : "chip"} onClick={() => toggle(p.id)}>
                {paramName(t, p.id)}
              </button>
            ))}
          </div>
        </details>
      )}

      <div className="trend-options">
        <label className="check">
          <input
            type="checkbox"
            checked={pairs}
            onChange={(e) => {
              setPairs(e.target.checked);
              save(PAIRS_KEY, e.target.checked);
            }}
          />
          {t.trends.pairs}
        </label>
        <label className="trend-ref">
          <span>{t.trends.ref}</span>
          <select value={refFile} onChange={(e) => setRefFile(e.target.value)}>
            <option value="">{t.trends.refNone}</option>
            {recordings.map((r) => (
              <option key={r.file} value={r.file}>
                {r.file.replace(/\.shrec$/, "")}
              </option>
            ))}
          </select>
        </label>
        {ref && refMarks.length > 0 && (
          <label className="trend-ref">
            <span>{t.trends.align}</span>
            <select value={align} onChange={(e) => setAlign(e.target.value)}>
              <option value="">{t.trends.alignStart}</option>
              {refMarks.map((m) => (
                <option key={m} value={m}>
                  {t.trends.alignMark(m)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {ref && align && !liveAnchor && <p className="fine warn-text">{t.trends.alignWaiting(align)}</p>}

      {lanes.length === 0 ? (
        chartable.length > 0 && <p className="empty">{t.trends.none}</p>
      ) : !started && !props.live ? (
        <p className="empty">{t.trends.waiting}</p>
      ) : (
        <Chart
          lanes={lanes}
          durationMs={duration}
          marks={marks}
          codeTimes={[]}
          view={view}
          // Brought back to the present at the same width: follow again.
          onView={(v) => setFrozen(v[1] >= now - 1000 && Math.abs(v[1] - v[0] - winMs) < 1000 ? null : v)}
          laneHeight={laneHeight}
          nav={t.chart}
          compareColor="grey"
          idleAt={frozen ? undefined : now}
        />
      )}
      {ref && <p className="fine">{t.trends.refLegend}</p>}
      <p className="fine">{t.trends.hint}</p>
    </div>
  );
}
