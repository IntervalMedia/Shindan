import { useEffect, useState } from "react";

import type { ParamInfo, Series } from "./api";
import { alarmState, parseLimit, setAlarm, setAlarmSound, useAlarms, type Alarm } from "./alarms";
import { Chart, type Lane } from "./Chart";
import { loadView, saveView, ViewSwitch, type DialView } from "./Drive";
import { Gauge, SPEEDO, TACH } from "./Gauge";
import { clock, formatText, formatValue } from "./format";
import { paramName, unitName, type Dict } from "./i18n";
import { outsideAtIdle, REFERENCE, warmIdle } from "./reference";

/// Start/stop, recording and marks: the same bar on the live and charts tabs.
export interface LiveBarProps {
  t: Dict;
  live: boolean;
  canStart: boolean;
  /// Start pressed, waiting for the first answer.
  starting?: boolean;
  record: boolean;
  onRecord(on: boolean): void;
  recordingFile: string | null;
  now: number;
  rate: number;
  onStart(): void;
  onStop(): void;
  onMark(text: string): void;
  onDrive(): void;
}

export function LiveBar(p: LiveBarProps) {
  const { t } = p;
  const [markText, setMarkText] = useState("");
  // Shown for a few seconds after a mark is put, so it is clear the press worked.
  const [placed, setPlaced] = useState<{ text: string; at: number; t: number } | null>(null);
  useEffect(() => {
    if (!placed) return;
    const id = window.setTimeout(() => setPlaced(null), 3000);
    return () => window.clearTimeout(id);
  }, [placed]);
  const submitMark = () => {
    const m = markText.trim();
    if (!m) return;
    // The same mark again within 2 s is a repeated press, not a new event.
    if (placed && placed.text === m && Date.now() - placed.at < 2000) return;
    p.onMark(m);
    setPlaced({ text: m, at: Date.now(), t: p.now });
    setMarkText("");
  };
  return (
    <div className="live-bar">
      {p.live ? (
        <button className="stop" onClick={p.onStop}>
          {t.live.stop}
        </button>
      ) : (
        <button className={`primary${p.starting ? " busy" : ""}`} disabled={!p.canStart || p.starting} onClick={p.onStart}>
          {p.starting ? t.live.starting : t.live.start}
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
      <SoundToggle t={t} />
      <button className="secondary drive-open" onClick={p.onDrive} title={t.drive.openHint}>
        {t.drive.open}
      </button>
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
            submitMark();
          }}
        >
          <input value={markText} placeholder={t.live.markPlaceholder} onChange={(e) => setMarkText(e.target.value)} />
          <button className="secondary" type="submit">
            {t.live.mark}
          </button>
          {placed && (
            <span className="mark-placed" role="status">
              ✓ {t.live.markPlaced(placed.text, clock(placed.t))}
            </span>
          )}
        </form>
      )}
    </div>
  );
}

export function BellIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className={on ? "bell on" : "bell"} aria-hidden="true">
      <path d="M4 11.5 V7.5 A4 4 0 0 1 12 7.5 V11.5 L13.2 12.6 H2.8 Z" />
      <path d="M6.6 14 A1.5 1.5 0 0 0 9.4 14" />
    </svg>
  );
}

/// Shown once the user has set at least one alarm.
function SoundToggle({ t }: { t: Dict }) {
  const { alarms, sound } = useAlarms();
  if (Object.keys(alarms).length === 0) return null;
  return (
    <button
      className={sound ? "sound-toggle on" : "sound-toggle"}
      onClick={() => setAlarmSound(!sound)}
      title={`${t.alarm.sound}: ${sound ? t.alarm.soundOn : t.alarm.soundOff}`}
      aria-pressed={sound}
    >
      <BellIcon on={sound} />
      {!sound && <i className="mute" />}
    </button>
  );
}

/// The user's own threshold for one parameter; shown over the tile.
function AlarmEditor({ t, id, unit, alarm, onClose }: { t: Dict; id: string; unit: string; alarm?: Alarm; onClose(): void }) {
  const [lo, setLo] = useState(alarm?.min?.toString() ?? "");
  const [hi, setHi] = useState(alarm?.max?.toString() ?? "");
  const min = parseLimit(lo);
  const max = parseLimit(hi);
  const valid = min !== undefined && max !== undefined && (min === null || max === null || min < max);
  return (
    <form
      className="alarm-editor"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        setAlarm(id, { min: min ?? null, max: max ?? null });
        onClose();
      }}
    >
      <b>{t.alarm.title}</b>
      <label>
        <span>{t.alarm.below}</span>
        <input value={lo} inputMode="decimal" onChange={(e) => setLo(e.target.value)} autoFocus />
        <small>{unit}</small>
      </label>
      <label>
        <span>{t.alarm.above}</span>
        <input value={hi} inputMode="decimal" onChange={(e) => setHi(e.target.value)} />
        <small>{unit}</small>
      </label>
      {!valid && <p className="fine warn-text">{t.alarm.invalid}</p>}
      <p className="fine">{t.alarm.hint}</p>
      <div className="alarm-buttons">
        <button className="primary small" type="submit" disabled={!valid}>
          {t.alarm.save}
        </button>
        {alarm && (
          <button
            className="secondary small"
            type="button"
            onClick={() => {
              setAlarm(id, null);
              onClose();
            }}
          >
            {t.alarm.remove}
          </button>
        )}
        <button className="link" type="button" onClick={onClose}>
          {t.alarm.cancel}
        </button>
      </div>
    </form>
  );
}

function Tile({ t, p, value, idle }: { t: Dict; p: ParamInfo; value?: number; idle: boolean }) {
  const { alarms } = useAlarms();
  const [editing, setEditing] = useState(false);
  const text = formatText(t, p.id, value);
  const unit = unitName(t, p.unit);
  const alarm = alarms[p.id];
  const alarmed = !text && alarmState(alarm, value) !== null;
  const ref = REFERENCE[p.id];
  const off = outsideAtIdle(p.id, value, idle);
  return (
    <div className={`tile ${alarmed ? "alarm" : ""} ${off ? "off-ref" : ""}`}>
      {editing && <AlarmEditor t={t} id={p.id} unit={unit} alarm={alarm} onClose={() => setEditing(false)} />}
      <div className="tile-head">
        <span className="tile-name" title={paramName(t, p.id)}>
          {paramName(t, p.id)}
        </span>
        {!text && (
          <button
            className="bell-btn"
            onClick={() => setEditing(true)}
            title={alarm ? t.alarm.set(alarm.min, alarm.max, unit) : t.alarm.add}
            aria-label={t.alarm.add}
          >
            <BellIcon on={!!alarm} />
          </button>
        )}
      </div>
      <span className={`tile-value ${text ? "text" : ""}`} title={text ?? undefined}>
        {text ?? <b className="num">{formatValue(p.id, value)}</b>}
        {!text && <small>{unit}</small>}
      </span>
      <span className="tile-ref" title={ref ? t.ref.tip(ref.page) : undefined}>
        {ref?.idle && `${t.ref.idle} ${ref.idle[0]}–${ref.idle[1]}`}
        {ref?.warmAbove !== undefined && `${t.ref.warm} > ${ref.warmAbove}`}
        {ref && ` · ${ref.page}`}
        {off && ` · ${t.ref.outside}`}
      </span>
    </div>
  );
}

interface Props extends Omit<LiveBarProps, "canStart"> {
  params: ParamInfo[];
  selected: string[];
  onSelect(ids: string[]): void;
  latest: Record<string, number>;
  history: Map<string, Series>;
  windowMs: number;
}

const VIEW_KEY = "shindan.liveView";

export function Live(p: Props) {
  const { t } = p;
  const { alarms } = useAlarms();
  const [view, setView] = useState<DialView>(() => loadView(VIEW_KEY));
  const toggle = (id: string) =>
    p.onSelect(p.selected.includes(id) ? p.selected.filter((x) => x !== id) : [...p.selected, id]);
  const shown = p.params.filter((x) => p.selected.includes(x.id));
  const lanes: Lane[] = shown
    .filter((x) => !x.id.startsWith("fuel_sys"))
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
        <LiveBar {...p} canStart={shown.length > 0} />

        <div className="tiles-head">
          <ViewSwitch
            t={t}
            view={view}
            onChange={(v) => {
              setView(v);
              saveView(VIEW_KEY, v);
            }}
          />
          {view === "gauges" && !shown.some((x) => x.id === "rpm" || x.id === "speed") && (
            <span className="fine">{t.gauges.choose}</span>
          )}
        </div>
        {view === "gauges" && (
          <div className="live-dials">
            {shown.some((x) => x.id === "rpm") && (
              <Gauge scale={TACH} id="rpm" value={p.latest.rpm} label="x1000r/min" title={paramName(t, "rpm")} alarm={!!alarmState(alarms.rpm, p.latest.rpm)} />
            )}
            {shown.some((x) => x.id === "speed") && (
              <Gauge scale={SPEEDO} id="speed" value={p.latest.speed} label="km/h" title={paramName(t, "speed")} alarm={!!alarmState(alarms.speed, p.latest.speed)} />
            )}
          </div>
        )}
        <div className="tiles">
          {shown.filter((x) => view !== "gauges" || (x.id !== "rpm" && x.id !== "speed")).map((x) => (
            <Tile key={x.id} t={t} p={x} value={p.latest[x.id]} idle={warmIdle(p.latest)} />
          ))}
        </div>

        {p.live && lanes.length > 0 && (
          <Chart lanes={lanes} durationMs={end} marks={[]} codeTimes={[]} view={[start, end]} onView={() => {}} idleAt={p.now} overview={false} />
        )}
      </div>
    </div>
  );
}
