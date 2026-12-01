import { useState } from "react";

import type { ParamInfo, Series } from "./api";
import { Chart, type Lane } from "./Chart";
import { formatText, formatValue } from "./format";
import { paramName, unitName, type Dict } from "./i18n";

interface Props {
  t: Dict;
  params: ParamInfo[];
  selected: string[];
  onSelect(ids: string[]): void;
  live: boolean;
  record: boolean;
  onRecord(on: boolean): void;
  recordingFile: string | null;
  latest: Record<string, number>;
  history: Map<string, Series>;
  now: number;
  rate: number;
  windowMs: number;
  onStart(): void;
  onStop(): void;
  onMark(text: string): void;
}

export function Live(p: Props) {
  const { t } = p;
  const [markText, setMarkText] = useState("");
  const toggle = (id: string) =>
    p.onSelect(p.selected.includes(id) ? p.selected.filter((x) => x !== id) : [...p.selected, id]);
  const shown = p.params.filter((x) => p.selected.includes(x.id));
  const lanes: Lane[] = shown
    .filter((x) => x.unit !== "" || !x.id.startsWith("fuel_sys"))
    .map((x) => ({
      series: p.history.get(x.id) ?? { id: x.id, unit: x.unit, t: [], v: [] },
      name: paramName(t, x.id),
      unit: unitName(t, x.unit),
    }));
  const end = Math.max(p.now, 2000);
  const start = Math.max(0, end - p.windowMs);

  return (
    <div className="live">
      <aside className="picker">
        <div className="field-head">
          <span className="label">{t.live.choose}</span>
          <span>
            <button className="link" disabled={p.live} onClick={() => p.onSelect(p.params.map((x) => x.id))}>
              {t.live.all}
            </button>{" "}
            <button className="link" disabled={p.live} onClick={() => p.onSelect([])}>
              {t.live.none}
            </button>
          </span>
        </div>
        <ul>
          {p.params.map((x) => (
            <li key={x.id}>
              <label className="check">
                <input type="checkbox" checked={p.selected.includes(x.id)} disabled={p.live} onChange={() => toggle(x.id)} />
                {paramName(t, x.id)}
              </label>
            </li>
          ))}
        </ul>
        <p className="fine">{t.live.hint}</p>
      </aside>

      <div className="live-main">
        <div className="live-bar">
          {p.live ? (
            <button className="stop" onClick={p.onStop}>
              {t.live.stop}
            </button>
          ) : (
            <button className="primary" disabled={shown.length === 0} onClick={p.onStart}>
              {t.live.start}
            </button>
          )}
          <label className="check">
            <input type="checkbox" checked={p.record} disabled={p.live} onChange={(e) => p.onRecord(e.target.checked)} />
            {t.live.record}
          </label>
          {p.live && (
            <span className="num muted">
              {p.rate.toFixed(1)} {t.live.rate}
            </span>
          )}
          {p.recordingFile && (
            <span className="rec">
              <span className="rec-dot" /> {t.live.recordingTo}: {p.recordingFile}
            </span>
          )}
          {p.recordingFile && (
            <form
              className="mark-bar"
              onSubmit={(e) => {
                e.preventDefault();
                if (markText.trim()) p.onMark(markText);
                setMarkText("");
              }}
            >
              <input value={markText} placeholder={t.live.markPlaceholder} onChange={(e) => setMarkText(e.target.value)} />
              <button className="secondary" type="submit">
                {t.live.mark}
              </button>
            </form>
          )}
        </div>

        <div className="tiles">
          {shown.map((x) => {
            const v = p.latest[x.id];
            const text = formatText(t, x.id, v);
            return (
              <div key={x.id} className="tile">
                <span className="tile-name">{paramName(t, x.id)}</span>
                <span className={`tile-value ${text ? "text" : ""}`}>
                  {text ?? <b className="num">{formatValue(x.id, v)}</b>}
                  {!text && <small>{unitName(t, x.unit)}</small>}
                </span>
              </div>
            );
          })}
        </div>

        {p.live && lanes.length > 0 && (
          <Chart lanes={lanes} durationMs={end} marks={[]} codeTimes={[]} view={[start, end]} onView={() => {}} />
        )}
      </div>
    </div>
  );
}
