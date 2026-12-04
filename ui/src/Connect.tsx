import { useEffect, useState } from "react";

import { backend, SIMULATOR, type ConnectOptions, type PortInfo, type Progress } from "./api";
import type { Dict } from "./i18n";

/// How to talk to the car: standard OBD-II, or Nissan Consult II (for the developer for now).
export type Mode = "obd" | "consult";

const MODE_KEY = "shindan.mode";

export function loadMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === "consult" ? "consult" : "obd";
  } catch {
    return "obd";
  }
}

export function saveMode(m: Mode) {
  try {
    localStorage.setItem(MODE_KEY, m);
  } catch {
    // Not kept: the next start opens in OBD-II.
  }
}

interface Props {
  t: Dict;
  busy: boolean;
  progress: Progress | null;
  mode: Mode;
  onMode(m: Mode): void;
  onConnect(source: string, opts: ConnectOptions): void;
}

const PROTOCOLS = ["auto", "iso14230-fast", "iso14230-slow", "iso9141"] as const;
const STAGES = ["wake", "pids", "info"] as const;

export function Connect({ t, busy, progress, mode, onMode, onConnect }: Props) {
  const [ports, setPorts] = useState<PortInfo[]>([]);
  const [port, setPort] = useState("");
  const [protocol, setProtocol] = useState<ConnectOptions["protocol"]>("auto");
  const [wake, setWake] = useState<ConnectOptions["wake"]>("break");
  const [trace, setTrace] = useState(false);

  const refresh = async () => {
    const list = await backend.listPorts();
    setPorts(list);
    setPort((current) => (list.some((p) => p.name === current) ? current : (list[0]?.name ?? "")));
  };

  useEffect(() => {
    void refresh();
  }, []);

  const chosen = ports.find((p) => p.name === port);
  const warn = chosen?.chip && chosen.chip in t.chipWarn ? t.chipWarn[chosen.chip as keyof Dict["chipWarn"]] : null;
  const opts: ConnectOptions = { protocol, wake, trace };
  const stage = progress ? STAGES.indexOf(progress.stage) : -1;

  return (
    <div className="connect">
      <div className="connect-card">
        <img className="connect-emblem" src="/emblem.png" alt="" />
        <h1>{t.connectTitle}</h1>
        <p className="muted">{t.connectHint}</p>

        <span className="label">{t.modes.title}</span>
        <div className="modes" role="radiogroup">
          {(["obd", "consult"] as const).map((m) => (
            <label key={m} className={`mode ${mode === m ? "selected" : ""}`}>
              <input type="radio" name="mode" checked={mode === m} onChange={() => onMode(m)} disabled={busy} />
              <span className="mode-name">
                {t.modes[m]}
                {m === "consult" && <span className="tag warn">{t.modes.dev}</span>}
              </span>
              <span className="mode-desc">{t.modes[`${m}Hint`]}</span>
            </label>
          ))}
        </div>

        <div className="field-head">
          <span className="label">{t.port}</span>
          <button className="link" onClick={refresh} disabled={busy}>
            {t.refresh}
          </button>
        </div>
        {ports.length === 0 ? (
          <p className="empty">{t.noPorts}</p>
        ) : (
          <div className="ports" role="radiogroup">
            {ports.map((p) => (
              <label key={p.name} className={`port ${port === p.name ? "selected" : ""}`}>
                <input type="radio" name="port" checked={port === p.name} onChange={() => setPort(p.name)} disabled={busy} />
                <span className="port-name">{p.name}</span>
                <span className="port-desc">{p.description ?? "—"}</span>
                {p.chip && <span className={`tag ${p.chip === "ftdi" ? "dark" : "warn"}`}>{t.chips[p.chip]}</span>}
              </label>
            ))}
          </div>
        )}
        {warn && <p className="warn-text">{warn}</p>}

        {busy ? (
          <div className="progress" aria-live="polite">
            <div className="progress-bar">
              <div style={{ width: `${Math.round(((stage + 1) / (STAGES.length + 1)) * 100)}%` }} />
            </div>
            <span>{progress ? t.stages[progress.stage] : t.stages.wake}</span>
          </div>
        ) : (
          <>
            <div className="actions">
              <button className="primary" disabled={!port} onClick={() => onConnect(port, opts)}>
                {t.connect}
              </button>
              <button className="secondary" onClick={() => onConnect(SIMULATOR, opts)}>
                {t.simulator}
                <small>{t.simulatorHint}</small>
              </button>
            </div>
            <details className="advanced">
              <summary>{t.advanced}</summary>
              <label className="field">
                <span>{t.protocol}</span>
                <select value={protocol} onChange={(e) => setProtocol(e.target.value as ConnectOptions["protocol"])}>
                  {PROTOCOLS.map((p) => (
                    <option key={p} value={p}>
                      {t.protocols[p]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t.wake}</span>
                <select value={wake} onChange={(e) => setWake(e.target.value as ConnectOptions["wake"])}>
                  {(["break", "zero-byte"] as const).map((w) => (
                    <option key={w} value={w}>
                      {t.wakes[w]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="check">
                <input type="checkbox" checked={trace} onChange={(e) => setTrace(e.target.checked)} />
                {t.traceOpt}
              </label>
              <p className="fine">{t.latencyTip}</p>
            </details>
          </>
        )}
      </div>
    </div>
  );
}
