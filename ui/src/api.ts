// The app's backend: Tauri commands in the desktop app, a small mock in a plain browser (used only
// to preview the interface; it never talks to a car).

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import { mockBackend } from "./mock";

export const SIMULATOR = "simulator";

export type Chip = "ftdi" | "ftdi-disabled" | "ch340" | "pl2303" | "usb";

export interface PortInfo {
  name: string;
  description: string | null;
  chip: Chip | null;
  vid: number | null;
  pid: number | null;
}

export type ProtocolId = "iso14230-fast" | "iso14230-slow" | "iso9141";

export interface ConnectOptions {
  protocol: "auto" | ProtocolId;
  wake: "break" | "zero-byte";
  trace: boolean;
}

export interface ParamInfo {
  id: string;
  pid: number;
  unit: string;
}

export interface EcuInfo {
  address: number | null;
  pids: number[];
}

export interface ConnectInfo {
  source: string;
  simulated: boolean;
  protocol: ProtocolId;
  keyBytes: string;
  echo: boolean;
  ecu: number | null;
  ecus: EcuInfo[];
  o2Layout: "two" | "four";
  params: ParamInfo[];
  vin: string | null;
  calids: string[];
  cvns: string[];
  cvnAdvertised: boolean;
  /// PID 1C as sent.
  obdStandard: number | null;
  /// From PID 13 or 1D: "B1S1"…
  o2Sensors: string[] | null;
  traceFile: string | null;
}

export interface Monitor {
  id: string;
  continuous: boolean;
  supported: boolean;
  complete: boolean;
}

export interface Readiness {
  mil: boolean;
  dtcCount: number;
  compressionIgnition: boolean;
  monitors: Monitor[];
}

export interface Value {
  id: string;
  unit: string;
  value: number;
}

export interface EcuCodes {
  address: number | null;
  stored: string[];
  pending: string[];
  /// The ECU answered mode 03 / mode 07; without an answer the lists are unknown, not empty.
  storedAnswered: boolean;
  pendingAnswered: boolean;
  readiness: Readiness | null;
  freeze: { dtc: string | null; values: Value[] } | null;
}

export interface TestInfo {
  ecu: number | null;
  tid: number;
  cid: number;
  value: number;
  limit: number;
  /// The limit is a minimum; otherwise a maximum.
  min: boolean;
  within: boolean;
}

export interface TestsInfo {
  supported: [number | null, number[]][];
  results: TestInfo[];
  file: string;
  readAt: string;
}

export interface CodesInfo {
  readAt: string;
  ecus: EcuCodes[];
}

export interface Sample {
  t: number;
  values: [string, number][];
  errors: number;
}

export interface Progress {
  stage: "wake" | "pids" | "info";
}

export interface UiError {
  kind: string;
  message: string;
}

export interface RecordingInfo {
  file: string;
  startedAt: string;
  durationMs: number;
  simulated: boolean;
  vin: string | null;
  sizeBytes: number;
  cutOff: boolean;
}

export interface Series {
  id: string;
  unit: string;
  t: number[];
  v: number[];
}

export interface ClearInfo {
  /// Per ECU: `refused` null = cleared, otherwise the refusal code (0x22: conditions not correct).
  ecus: { address: number | null; refused: number | null }[];
  /// Codes read again right after.
  codes: CodesInfo | null;
}

/// C-19: what clearing one unit's codes over Consult gave.
export interface UnitClear {
  unit: string;
  answered: boolean;
  before: { code: string; bytes: string }[] | null;
  /// `54` came back.
  cleared: boolean;
  refused: number | null;
  clearRaw: string | null;
  after: { code: string; bytes: string }[] | null;
  report: string;
}

/// C-16: one ECU's own fault codes read with `A3`.
export interface UnitCodes {
  unit: string;
  answered: boolean;
  refused: number | null;
  raw: string | null;
  codes: { code: string; bytes: string }[] | null;
  obd: string[];
  report: string;
}

export interface ProbeInfo {
  file: string;
  answered: boolean;
  ecuId: string | null;
  localIds: number;
  /// CIDs the ECU listed in its bitmaps.
  listed: number;
  cids: number;
  kind: "short" | "short-full" | "bitmaps" | "tcm" | "abs" | "awd" | "tcm-full" | "abs-full" | "awd-full";
  end: "complete" | "stopped" | "ecu-silent" | "port";
  /// The last parameter number asked (hex).
  lastCid: string | null;
  /// CIDs after which the ECU restarted; skipped.
  restarts: string[];
}

export interface LinkEvent {
  state: "lost" | "restored" | "gaveUp";
  seconds: number;
}

export interface LoadedRecording {
  header: {
    startedAt: string;
    source: string;
    simulated: boolean;
    protocol: ProtocolId;
    ecu: number | null;
    vin: string | null;
    app: string;
  };
  series: Series[];
  marks: [number, string][];
  /// `link-lost`, `link-restored`.
  events: [number, string][];
  codes: [number, string[], string[]][];
  durationMs: number;
  cutOff: boolean;
  skippedLines: number;
}

export interface Backend {
  listPorts(): Promise<PortInfo[]>;
  connect(source: string, options: ConnectOptions): Promise<ConnectInfo>;
  disconnect(): Promise<string | null>;
  readCodes(): Promise<CodesInfo>;
  /// Mode 04, only after the user confirmed.
  clearCodes(): Promise<ClearInfo>;
  /// Mode 06: results of the on-board tests (not while live data runs).
  readTests(): Promise<TestsInfo>;
  /// CVN again, patiently (up to 30 s); empty if the ECU still gives none.
  readCvn(): Promise<string[]>;
  /// C-10: Consult II live data for these CIDs (hex); the CSV file name if recording.
  /// `unit`: the transmission or AWD ECU (C-14, research mode); the engine ECU when absent.
  consultLiveStart(cids: string[], record: boolean, unit?: "tcm" | "awd" | "abs"): Promise<string | null>;
  /// C-19: clear one unit's codes over Consult (`14`), A3 before and after.
  consultClear(unit: "tcm" | "awd" | "abs"): Promise<UnitClear>;
  consultLiveStop(): Promise<void>;
  onConsultSample(f: (s: { t: number; cid: number; data: number[] }) => void): () => void;
  onConsultLiveEnded(f: (e: { file: string | null; error: UiError | null }) => void): () => void;
  /// Writes a report (`report`, .html, into Reports) or a CSV export (`csv`, into Exports); opens it if asked.
  saveFile(kind: "report" | "csv" | "stall", name: string, content: string, open: boolean): Promise<string>;
  /// Consult II probe (docs/protocol.md §11); progress comes through onProbeProgress.
  consultProbe(kind: ProbeInfo["kind"]): Promise<ProbeInfo>;
  /// Stop button of the probe: it ends after the request in flight, the report is kept.
  consultStop(): Promise<void>;
  /// C-16 (research mode): fault codes of one ECU with `A3`.
  consultCodes(unit: "ecm" | "tcm" | "awd" | "abs"): Promise<UnitCodes>;
  onProbeProgress(f: (p: { done: number; total: number }) => void): () => void;
  startLive(pids: number[], record: boolean): Promise<string | null>;
  stopLive(): Promise<string | null>;
  addMark(text: string): Promise<number>;
  listRecordings(): Promise<RecordingInfo[]>;
  loadRecording(file: string): Promise<LoadedRecording>;
  /// Moves a recording to Recordings\Deleted.
  deleteRecording(file: string): Promise<void>;
  /// Keeps `fromMs..toMs`; the full original goes to Recordings\Deleted.
  trimRecording(file: string, fromMs: number, toMs: number): Promise<void>;
  openFolder(which: "recordings" | "logs" | "bundles" | "consult" | "tests" | "reports" | "exports"): Promise<void>;
  /// Packs all the app's files into one zip for the developer; returns its name.
  exportBundle(): Promise<string>;
  /// A line for the program log.
  appLog(line: string): Promise<void>;
  onProgress(f: (p: Progress) => void): () => void;
  onSample(f: (s: Sample) => void): () => void;
  onLiveEnded(f: (e: { error: UiError | null; file: string | null }) => void): () => void;
  onConnectionLost(f: () => void): () => void;
  onLink(f: (e: LinkEvent) => void): () => void;
  /// Writing the recording failed (disk full, no access): live data goes on, the recording stops.
  onRecordingFailed(f: (e: UiError) => void): () => void;
}

export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

function sub<T>(event: string, f: (payload: T) => void): () => void {
  let un: UnlistenFn | null = null;
  let dead = false;
  listen<T>(event, (e) => f(e.payload)).then((u) => (dead ? u() : (un = u)));
  return () => {
    dead = true;
    un?.();
  };
}

const tauriBackend: Backend = {
  listPorts: () => invoke("list_ports"),
  connect: (source, options) => invoke("connect", { source, options }),
  disconnect: () => invoke("disconnect"),
  readCodes: () => invoke("read_codes"),
  clearCodes: () => invoke("clear_codes"),
  readTests: () => invoke("read_tests"),
  readCvn: () => invoke("read_cvn"),
  consultLiveStart: (cids, record, unit) => invoke("consult_live_start", { cids, record, unit: unit ?? null }),
  consultClear: (unit) => invoke("consult_clear", { unit }),
  consultLiveStop: () => invoke("consult_live_stop"),
  onConsultSample: (f) => sub("consult-sample", f),
  onConsultLiveEnded: (f) => sub("consult-live-ended", f),
  saveFile: (kind, name, content, open) => invoke("save_file", { kind, name, content, open }),
  consultProbe: (kind) => invoke("consult_probe", { kind }),
  consultStop: () => invoke("consult_stop"),
  consultCodes: (unit) => invoke("consult_codes", { unit }),
  onProbeProgress: (f) => sub("probe-progress", f),
  startLive: (pids, record) => invoke("start_live", { options: { pids, record } }),
  stopLive: () => invoke("stop_live"),
  addMark: (text) => invoke("add_mark", { text }),
  listRecordings: () => invoke("list_recordings"),
  loadRecording: (file) => invoke("load_recording", { file }),
  deleteRecording: (file) => invoke("delete_recording", { file }),
  trimRecording: (file, fromMs, toMs) => invoke("trim_recording", { file, fromMs, toMs }),
  openFolder: (which) => invoke("open_folder", { which }),
  exportBundle: () => invoke("export_bundle"),
  appLog: (line) => invoke("app_log", { line }),
  onProgress: (f) => sub("progress", f),
  onSample: (f) => sub("sample", f),
  onLiveEnded: (f) => sub("live-ended", f),
  onConnectionLost: (f) => sub("connection-lost", () => f()),
  onLink: (f) => sub("link", f),
  onRecordingFailed: (f) => sub("recording-failed", f),
};

export const backend: Backend = inTauri ? tauriBackend : mockBackend;

export function asUiError(e: unknown): UiError {
  if (e && typeof e === "object" && "kind" in e) return e as UiError;
  return { kind: "internal", message: String(e) };
}
