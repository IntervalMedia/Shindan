import { useEffect, useRef, useState } from "react";

import { activeAlarms, useAlarmSound, useAlarms } from "./alarms";
import { asUiError, backend, inTauri, type TestsInfo, type CodesInfo, type ConnectInfo, type ConnectOptions, type LinkEvent, type Progress, type Series, type UiError } from "./api";
import { Analysis } from "./Analysis";
import { Codes } from "./Codes";
import { CheckWizard, type CheckResults } from "./CheckWizard";
import { buildReport, reportName } from "./report";
import { Consult } from "./Consult";
import { AwdView } from "./AwdView";
import { ConsultLive } from "./ConsultLive";
import { Connect, loadMode, saveMode, type Mode } from "./Connect";
import { Drive } from "./Drive";
import { DriveCycle } from "./driveCycle";
import { DriveCycleView } from "./DriveCycleView";
import { Learn } from "./Learn";
import { ecuName } from "./format";
import { freshValues } from "./fresh";
import { FUEL_NEEDS, FUEL_PARAMS, FuelTrip, isFuel, loadFactor, saveFactor } from "./fuel";
import { dicts, initialLang, LANGS, paramName, saveLang, type Lang } from "./i18n";
import { Live } from "./Live";
import { ReadinessView } from "./Readiness";
import { Recordings } from "./Recordings";
import { LONG_HISTORY_MS, Trends } from "./Trends";
import { Tests } from "./Tests";

/// What the chart under the live tiles shows.
const LIVE_WINDOW_MS = 60_000;

export function App() {
  const [lang, setLang] = useState<Lang>(initialLang);
  const t = dicts[lang];
  const [page, setPage] = useState<"diag" | "learn" | "recordings">("diag");
  const [conn, setConn] = useState<ConnectInfo | null>(null);
  const [mode, setModeState] = useState<Mode>(loadMode);
  /// The port and options of the last connection, to connect again in the other mode.
  const lastConnect = useRef<{ source: string; options: ConnectOptions } | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<UiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<"codes" | "check" | "readiness" | "tests" | "live" | "trends" | "analysis" | "consult" | "consultLive" | "awd">("codes");
  /// Consult II live data runs: the link is busy until it stops.
  const [consultLive, setConsultLive] = useState(false);
  // OBD live data: Start pressed, waiting for the backend.
  const [starting, setStarting] = useState(false);
  // Consult research mode (docs/protocol.md §11.12): off at every start of the program.
  const [research, setResearch] = useState(false);
  const [codes, setCodes] = useState<CodesInfo | null>(null);
  const [checkResults, setCheckResults] = useState<CheckResults>({ codes: null, phases: {} });
  const [tests, setTests] = useState<TestsInfo | null>(null);
  const [reading, setReading] = useState(false);
  const [live, setLive] = useState(false);
  const [record, setRecord] = useState(true);
  const [recordingFile, setRecordingFile] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [link, setLink] = useState<LinkEvent | null>(null);
  const [drive, setDrive] = useState(false);
  const [marks, setMarks] = useState<{ t: number; text: string }[]>([]);
  const [keyMark, setKeyMark] = useState<{ text: string; n: number } | null>(null);
  const { alarms, sound } = useAlarms();
  const [, setTick] = useState(0);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // Script errors go to the program log, so a problem at the car can be traced afterwards.
  useEffect(() => {
    if (!inTauri) return;
    const log = (text: string) => void backend.appLog(text).catch(() => undefined);
    const onError = (e: ErrorEvent) => log(`script error: ${e.message} at ${e.filename}:${e.lineno}`);
    const onRejection = (e: PromiseRejectionEvent) => {
      const r = e.reason as { kind?: unknown; message?: unknown } | undefined;
      // Backend errors are already in the log.
      if (r && typeof r === "object" && "kind" in r) return;
      log(`unhandled: ${String(r instanceof Error ? r.message : r)}`);
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  const latest = useRef<Record<string, number>>({});
  /// The manual's driving pattern for monitor readiness, followed from live samples.
  const cycle = useRef(new DriveCycle());
  const history = useRef(new Map<string, Series>());
  const now = useRef(0);
  const fuelTrip = useRef(new FuelTrip());
  const fuelFactor = useRef(loadFactor());
  const [factor, setFactor] = useState(fuelFactor.current);
  const reads = useRef<number[]>([]);

  useEffect(() => {
    const subs = [
      backend.onProgress(setProgress),
      backend.onSample((s) => {
        now.current = s.t;
        cycle.current.feed(s.t, s.values);
        reads.current.push(performance.now());
        // Fuel estimate: computed here from the newest MAF and speed whenever MAF arrives.
        const val = (id: string) => s.values.find(([i]) => i === id)?.[1];
        const maf = val("maf");
        const fuel = maf === undefined ? [] : fuelTrip.current.feed(s.t, maf, val("speed") ?? latest.current.speed, fuelFactor.current);
        for (const [id, v] of [...s.values, ...fuel]) {
          latest.current[id] = v;
          let h = history.current.get(id);
          if (!h) {
            h = { id, unit: "", t: [], v: [] };
            history.current.set(id, h);
          }
          h.t.push(s.t);
          h.v.push(v);
          while (h.t.length && h.t[0] < s.t - LONG_HISTORY_MS) {
            h.t.shift();
            h.v.shift();
          }
        }
      }),
      backend.onLiveEnded((e) => {
        setLive(false);
        setRecordingFile(null);
        if (e.error) setError(e.error);
        if (e.file) setNotice(`${t.live.saved}: ${e.file}`);
      }),
      backend.onConnectionLost(() => {
        setLive(false);
        setRecordingFile(null);
        setConn(null);
        setDrive(false);
        setLink((l) => (l?.state === "gaveUp" ? l : { state: "gaveUp", seconds: 0 }));
      }),
      backend.onLink(setLink),
      backend.onRecordingFailed((e) => {
        setRecordingFile(null);
        setError(e);
      }),
    ];
    return () => subs.forEach((u) => u());
  }, [t]);

  // "Link restored" goes away by itself after a while.
  useEffect(() => {
    if (link?.state !== "restored") return;
    const id = window.setTimeout(() => setLink(null), 8000);
    return () => window.clearTimeout(id);
  }, [link]);

  // Redraw live values ~8 times a second rather than on every sample.
  useEffect(() => {
    if (!live) return;
    const id = window.setInterval(() => setTick((n) => n + 1), 120);
    return () => clearInterval(id);
  }, [live]);

  const changeLang = (l: Lang) => {
    setLang(l);
    saveLang(l);
  };

  const setMode = (m: Mode) => {
    setModeState(m);
    saveMode(m);
  };

  const connect = async (source: string, options: ConnectOptions, as: Mode = mode) => {
    lastConnect.current = { source, options };
    setBusy(true);
    setError(null);
    setNotice(null);
    setProgress(null);
    try {
      const info = await backend.connect(source, options);
      setLink(null);
      setCvnState("idle");
      setTests(null);
      cycle.current.reset();
      setConn(info);
      setCodes(null);
      const defaults = ["rpm", "speed", "ect", "stft1", "ltft1", "stft2", "ltft2", "maf", "timing", "o2_b1s1", "o2_b2s1"];
      setSelected(info.params.filter((p) => defaults.includes(p.id)).map((p) => p.id));
      if (as === "consult") {
        setTab("consultLive");
      } else {
        setTab("codes");
        void readCodes();
      }
    } catch (e) {
      setError(asUiError(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const disconnect = async () => {
    try {
      // Consult II live data holds the link: stop it first, it hands OBD back by itself.
      if (consultLive) {
        await backend.consultLiveStop();
        setConsultLive(false);
      }
      const file = await backend.disconnect();
      if (file) setNotice(`${t.live.saved}: ${file}`);
    } catch (e) {
      setError(asUiError(e));
    }
    setConn(null);
    setLive(false);
    setRecordingFile(null);
  };

  const [cvnState, setCvnState] = useState<"idle" | "reading" | "none">("idle");
  const readCvn = async () => {
    setCvnState("reading");
    setError(null);
    try {
      const list = await backend.readCvn();
      if (list.length > 0) {
        setConn((c) => (c ? { ...c, cvns: list } : c));
        setCvnState("idle");
      } else {
        setCvnState("none");
      }
    } catch (e) {
      setError(asUiError(e));
      setCvnState("idle");
    }
  };

  /// The other mode: disconnect, then connect again with the same port and options.
  const switchMode = async () => {
    const next: Mode = mode === "obd" ? "consult" : "obd";
    const last = lastConnect.current;
    await disconnect();
    setMode(next);
    if (last) await connect(last.source, last.options, next);
  };

  const readCodes = async () => {
    setReading(true);
    setError(null);
    try {
      setCodes(await backend.readCodes());
    } catch (e) {
      setError(asUiError(e));
    } finally {
      setReading(false);
    }
  };

  /// Report of what was read in this session (`suffix` and `note` say why it was made).
  const saveReport = async (open: boolean, suffix = "", note?: string, checks?: CheckResults) => {
    if (!conn) return null;
    const html = buildReport({
      t,
      lang,
      conn,
      codes,
      tests,
      params: conn.params,
      latest: freshValues(latest.current, history.current, now.current),
      history: [...history.current.values()],
      note,
      checks,
    });
    return backend.saveFile("report", reportName(new Date(), suffix), html, open);
  };

  const report = async () => {
    setError(null);
    try {
      const name = await saveReport(true);
      if (name) setNotice(t.report.saved(name));
    } catch (e) {
      setError(asUiError(e));
    }
  };

  const checkReport = async () => {
    setError(null);
    try {
      const name = await saveReport(true, t.check.reportSuffix, t.check.reportNote, checkResults);
      if (name) setNotice(t.report.saved(name));
    } catch (e) {
      setError(asUiError(e));
    }
  };

  const clearCodes = async () => {
    setError(null);
    try {
      // What is about to be cleared is kept first (codes, freeze frame, readiness, tests).
      if (codes) await saveReport(false, t.report.beforeClearSuffix, t.report.beforeClear);
      const r = await backend.clearCodes();
      if (r.codes) setCodes(r.codes);
      return r;
    } catch (e) {
      setError(asUiError(e));
      return null;
    }
  };

  const startLive = () => startLiveWith(selected);
  /// Live data for these value ids (the Live tab's choice, or the car check's own set).
  const startLiveWith = async (ids: string[]) => {
    if (!conn || starting) return;
    setStarting(true);
    // The fuel estimate needs MAF and speed polled even when only its tile is chosen.
    const needs = ids.some(isFuel) ? FUEL_NEEDS.filter((pid) => conn.params.some((p) => p.pid === pid)) : [];
    const pids = [...new Set([...conn.params.filter((p) => ids.includes(p.id)).map((p) => p.pid), ...needs])];
    fuelTrip.current.reset();
    history.current.clear();
    latest.current = {};
    setMarks([]);
    reads.current = [];
    // The backend's clock starts again from zero with every start; so does the chart.
    now.current = 0;
    setError(null);
    setNotice(null);
    try {
      const file = await backend.startLive(pids, record);
      setRecordingFile(file);
      setLive(true);
    } catch (e) {
      setError(asUiError(e));
    } finally {
      setStarting(false);
    }
  };

  const stopLive = async () => {
    try {
      const file = await backend.stopLive();
      setNotice(file ? `${t.live.saved}: ${file}` : t.live.stopped);
    } catch (e) {
      setError(asUiError(e));
    }
    setLive(false);
    setRecordingFile(null);
  };

  const mark = async (text: string) => {
    try {
      const at = await backend.addMark(text);
      setMarks((m) => [...m, { t: at, text }]);
    } catch (e) {
      setError(asUiError(e));
    }
  };

  // F1–F4 put the quick marks while recording, on any screen.
  const quickMark = useRef<(i: number) => void>(() => undefined);
  quickMark.current = (i) => {
    const text = t.drive.quickMarks[i];
    if (live && recordingFile && text) {
      void mark(text);
      setKeyMark((m) => ({ text, n: (m?.n ?? 0) + 1 }));
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const i = ["F1", "F2", "F3", "F4"].indexOf(e.key);
      if (i < 0) return;
      e.preventDefault();
      quickMark.current(i);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const codeCount = codes ? codes.ecus.reduce((n, e) => n + e.stored.length + e.pending.length, 0) : 0;
  // The ECU's values plus the fuel estimate, when the ECU reports MAF.
  const allParams = conn ? [...conn.params, ...(conn.params.some((p) => p.pid === 0x10) ? FUEL_PARAMS : [])] : [];
  const polled = allParams.filter((p) => selected.includes(p.id));
  const changeFactor = (v: number) => {
    fuelFactor.current = v;
    saveFactor(v);
    setFactor(v);
  };
  // While live data runs, only values that are still current count (no stale number on screen).
  const current = live ? freshValues(latest.current, history.current, now.current) : latest.current;
  const alarmed = live ? activeAlarms(alarms, current) : [];
  useAlarmSound(alarmed, sound);

  // Reads per second over the last 3 s.
  const cut = performance.now() - 3000;
  reads.current = reads.current.filter((x) => x > cut);
  const rate = reads.current.length / 3;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="/emblem.png" alt="" />
          <div>
            <strong>Shindan</strong>
            <span>
              {t.subtitle} · v{__APP_VERSION__}
            </span>
          </div>
        </div>
        <nav className="pages">
          {(["diag", "learn", "recordings"] as const).map((p) => (
            <button key={p} className={page === p ? "active" : ""} onClick={() => setPage(p)}>
              {t.nav[p]}
            </button>
          ))}
        </nav>
        <div className="spacer" />
        {conn?.simulated && <span className="preview-flag">{t.demoBanner}</span>}
        {!inTauri && <span className="preview-flag browser">{t.browserPreview}</span>}
        <div className="lang">
          {LANGS.map((l) => (
            <button key={l.id} className={lang === l.id ? "active" : ""} onClick={() => changeLang(l.id)}>
              {l.label}
            </button>
          ))}
        </div>
      </header>

      {link && (
        <div className={`link-banner ${link.state}`} role="status">
          {link.state === "lost" ? t.link.lost : link.state === "restored" ? t.link.restored(link.seconds) : t.link.gaveUp}
          {link.state === "gaveUp" && (
            <button className="link" onClick={() => setLink(null)}>
              ×
            </button>
          )}
        </div>
      )}
      {alarmed.length > 0 && (
        <div className="alarm-banner" role="alert">
          {t.alarm.out(alarmed.map((id) => paramName(t, id)).join(", "))}
        </div>
      )}
      {error && (
        <div className="alert" role="alert">
          <b>{t.errors[error.kind] ?? t.errors.internal}</b>
          <span className="muted">{error.message}</span>
          <button className="link" onClick={() => setError(null)}>
            ×
          </button>
        </div>
      )}
      {notice && (
        <div className="notice">
          <span>{notice}</span>
          <button className="link" onClick={() => backend.openFolder("recordings")}>
            {t.recordings.openFolder}
          </button>
          <button className="link" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      )}

      <main className="main">
        {/* Always mounted: a procedure goes on while the user connects or looks at live data. */}
        <div className="workspace" style={{ display: page === "learn" ? undefined : "none" }}>
          <Learn t={t} connected={!!conn && mode === "obd"} live={live} />
        </div>
        {page === "learn" ? null : page === "recordings" ? (
          <Recordings t={t} lang={lang} />
        ) : !conn ? (
          <Connect t={t} busy={busy} progress={progress} mode={mode} onMode={setMode} onConnect={(s, o) => connect(s, o)} />
        ) : (
          <div className="workspace">
            <section className="ecu-bar">
              <dl>
                <dt>{t.modes.title}</dt>
                <dd>
                  {t.modes[mode]}
                </dd>
                <dt>{t.connected.protocol}</dt>
                <dd>
                  {t.protocols[conn.protocol]}
                  <small className="muted">
                    {" "}
                    · {t.connected.keyBytes} {conn.keyBytes}
                    {conn.echo ? ` · ${t.connected.echo}` : ""}
                  </small>
                </dd>
                <dt>{t.connected.ecu}</dt>
                <dd className="num">
                  {ecuName(conn.ecu)}
                  {conn.ecus.length > 1 && (
                    <small className="muted">
                      {" "}
                      · {t.connected.ecus}: {conn.ecus.map((e) => ecuName(e.address)).join(", ")}
                    </small>
                  )}
                </dd>
                <dt>{t.connected.vin}</dt>
                <dd className="num">{conn.vin ?? t.connected.none}</dd>
                <dt>{t.connected.calid}</dt>
                <dd className="num">{conn.calids.length ? conn.calids.join(", ") : t.connected.none}</dd>
                {(conn.cvns.length > 0 || conn.cvnAdvertised) && (
                  <>
                    <dt>CVN</dt>
                    <dd className="num">
                      {conn.cvns.length > 0 ? (
                        conn.cvns.join(", ")
                      ) : (
                        <>
                          <span className="muted">{cvnState === "reading" ? t.connected.cvnReading : cvnState === "none" ? t.connected.cvnNone : t.connected.cvnMissing}</span>{" "}
                          {cvnState !== "reading" && !live && (
                            <button className="link" onClick={readCvn}>
                              {t.connected.cvnRetry}
                            </button>
                          )}
                        </>
                      )}
                    </dd>
                  </>
                )}
                {conn.obdStandard !== null && (
                  <>
                    <dt>{t.connected.standard}</dt>
                    <dd>{t.connected.standards[conn.obdStandard] ?? `0x${conn.obdStandard.toString(16).toUpperCase().padStart(2, "0")}`}</dd>
                  </>
                )}
                {conn.o2Sensors && (
                  <>
                    <dt>{t.connected.o2}</dt>
                    <dd className="num">{conn.o2Sensors.join(", ") || t.connected.none}</dd>
                  </>
                )}
              </dl>
              <div className="ecu-actions">
                {conn.traceFile && (
                  <button className="link" onClick={() => backend.openFolder("logs")}>
                    {t.connected.trace}: {conn.traceFile}
                  </button>
                )}
                {mode === "obd" && (
                  <button className="secondary" onClick={report} disabled={busy}>
                    {t.report.button}
                  </button>
                )}
                <button className="secondary" onClick={switchMode} disabled={busy || consultLive}>
                  {mode === "obd" ? t.modes.toConsult : t.modes.toObd}
                </button>
                <button className="secondary" onClick={disconnect}>
                  {t.connected.disconnect}
                </button>
              </div>
            </section>

            <nav className="tabs">
              {(mode === "consult" ? (["consultLive", "awd", "consult"] as const) : (["codes", "check", "readiness", "tests", "live", "trends", "analysis"] as const)).map((k) => (
                // While Consult live data runs, its tab stays put: leaving it would leave the run without a Stop button.
                <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)} disabled={mode === "consult" && consultLive && tab !== k}>
                  {t.tabs[k]}
                  {k === "codes" && codeCount > 0 && <em>{codeCount}</em>}
                  {(k === "live" || k === "trends") && live && <span className="rec-pip" />}
                </button>
              ))}
            </nav>

            {tab === "codes" && (
              <Codes t={t} lang={lang} codes={codes} reading={reading} onRead={readCodes} live={live} onClear={clearCodes} />
            )}
            {tab === "check" && (
              <CheckWizard
                t={t}
                available={conn.params.map((p) => p.id)}
                codes={codes}
                reading={reading}
                onReadCodes={readCodes}
                live={live}
                starting={starting}
                onStart={startLiveWith}
                onStop={stopLive}
                history={history.current}
                results={checkResults}
                onResults={setCheckResults}
                onReport={checkReport}
              />
            )}
            {tab === "consult" && <Consult t={t} lang={lang} live={live || consultLive} research={research} onResearch={setResearch} onError={setError} />}
            {tab === "awd" && <AwdView t={t} onError={setError} onRunning={setConsultLive} />}
            {tab === "consultLive" && <ConsultLive t={t} lang={lang} research={research} onError={setError} onRunning={setConsultLive} />}
            {tab === "tests" && <Tests t={t} lang={lang} live={live} info={tests} onInfo={setTests} onError={setError} />}
            {tab === "analysis" && (
              <div className="panel">
                <p className="fine">{t.analysis.hint}</p>
                <Analysis t={t} series={[...history.current.values()]} factor={factor} onFactor={changeFactor} />
              </div>
            )}
            {tab === "readiness" && (
              <>
                <ReadinessView t={t} codes={codes} reading={reading} onRead={readCodes} />
                <DriveCycleView
                  t={t}
                  state={cycle.current.s}
                  canWatch={live && ["rpm", "speed", "ect"].every((id) => selected.includes(id))}
                  onReset={() => {
                    cycle.current.reset();
                    setTick((n) => n + 1);
                  }}
                />
              </>
            )}
            {tab === "live" && (
              <Live
                t={t}
                params={allParams}
                selected={selected}
                onSelect={setSelected}
                live={live}
                record={record}
                onRecord={setRecord}
                recordingFile={recordingFile}
                latest={current}
                history={history.current}
                now={now.current}
                rate={rate}
                onStart={startLive}
                starting={starting}
                onStop={stopLive}
                onMark={mark}
                onDrive={() => setDrive(true)}
                windowMs={LIVE_WINDOW_MS}
              />
            )}
            {tab === "trends" && (
              <Trends
                t={t}
                params={polled}
                history={history.current}
                marks={marks}
                live={live}
                canStart={polled.length > 0}
                record={record}
                onRecord={setRecord}
                recordingFile={recordingFile}
                now={now.current}
                rate={rate}
                onStart={startLive}
                starting={starting}
                onStop={stopLive}
                onMark={mark}
                onDrive={() => setDrive(true)}
                onError={setError}
              />
            )}
            {drive && (
              <Drive
                t={t}
                params={polled}
                latest={current}
                now={now.current}
                live={live}
                canStart={polled.length > 0}
                recordingFile={recordingFile}
                link={link}
                keyMark={keyMark}
                onMark={mark}
                onStart={startLive}
                starting={starting}
                onStop={stopLive}
                onClose={() => setDrive(false)}
              />
            )}
          </div>
        )}
      </main>
      <footer className="footer fine">{t.readOnly}</footer>
    </div>
  );
}

