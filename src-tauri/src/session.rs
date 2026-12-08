//! The connection to the car: one worker thread owns the K-line and does everything on it —
//! keep-alive, codes, live data, recording — so requests never overlap. Commands from the UI reach
//! it through a channel.

use std::collections::{BTreeMap, BTreeSet};
use std::fs::File;
use std::io::{BufWriter, Write as _};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use chrono::Local;
use kline::trace::TraceLink;
use kline::{Link, Protocol, Timing, Wake};
use obd::consult;
use obd::pids::{all_params, live_schedule, params_of, Readiness};
use obd::recording::{self, Header, Writer};
use obd::{Cleared, Client, Ecu, O2Layout};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::applog;
use crate::files::{self, CONSULT_DIR, LOGS_DIR, RECORDINGS_DIR, TESTS_DIR};
use crate::links::{DemoLink, SerialLink};

pub const SIMULATOR: &str = "simulator";
const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
/// A request at least this often keeps the session open (P3max is 5 s).
const KEEP_ALIVE: Duration = Duration::from_secs(2);
/// After this many failed or unanswered requests in a row the link counts as lost.
const MAX_ERRORS: u32 = 3;
/// How long the worker tries to get a lost link back before it gives up (K-13).
const RESTORE_FOR: Duration = Duration::from_secs(60);

type BoxLink = Box<dyn Link + Send>;

/// An error the UI can translate by `kind`.
#[derive(Debug, Clone, Serialize)]
pub struct UiError {
    kind: &'static str,
    message: String,
}

impl From<kline::Error> for UiError {
    fn from(e: kline::Error) -> Self {
        UiError {
            kind: e.kind(),
            message: e.to_string(),
        }
    }
}

pub fn ui_error(kind: &'static str, message: impl Into<String>) -> UiError {
    UiError {
        kind,
        message: message.into(),
    }
}

pub type CmdResult<T> = Result<T, UiError>;

#[derive(Default)]
pub struct AppState {
    worker: Mutex<Option<Worker>>,
    /// The recording being written now, so it cannot be deleted or trimmed meanwhile.
    recording: Arc<Mutex<Option<String>>>,
    /// Set by the stop button of the Consult II probe; the worker is busy with the probe meanwhile.
    probe_stop: Arc<AtomicBool>,
    /// Set by the stop button of Consult II live data (C-10).
    consult_stop: Arc<AtomicBool>,
}

/// The file being recorded right now, if any.
pub fn recording_now(state: &AppState) -> Option<String> {
    state.recording.lock().ok().and_then(|r| r.clone())
}

struct Worker {
    tx: Sender<Cmd>,
    join: JoinHandle<()>,
}

enum Cmd {
    ReadCodes(Sender<CmdResult<CodesInfo>>),
    StartLive {
        pids: Vec<u8>,
        record: bool,
        reply: Sender<CmdResult<Option<String>>>,
    },
    StopLive(Sender<Option<String>>),
    Mark(String, Sender<CmdResult<u64>>),
    ClearCodes(Sender<CmdResult<ClearInfo>>),
    Probe(consult::Kind, Sender<CmdResult<ProbeInfo>>),
    /// C-16: fault codes of one ECU with `A3`.
    ConsultCodes(u8, Sender<CmdResult<UnitCodes>>),
    /// C-19: clear one unit's codes with `14` (A3 before and after).
    ConsultClear(u8, Sender<CmdResult<UnitClear>>),
    Tests(Sender<CmdResult<TestsInfo>>),
    Cvn(Sender<CmdResult<Vec<String>>>),
    /// ECU address, CIDs, record.
    ConsultLive(u8, Vec<u16>, bool, Sender<CmdResult<Option<String>>>),
    Close(Sender<Option<String>>),
}

fn worker_tx(state: &State<'_, AppState>) -> CmdResult<Sender<Cmd>> {
    let guard = state
        .worker
        .lock()
        .map_err(|_| ui_error("internal", "state lock"))?;
    guard
        .as_ref()
        .map(|w| w.tx.clone())
        .ok_or_else(|| ui_error("not-connected", "not connected"))
}

/// Sends a command to the worker and waits for its answer off the async runtime.
async fn ask<T: Send + 'static>(
    state: State<'_, AppState>,
    make: impl FnOnce(Sender<T>) -> Cmd + Send + 'static,
) -> CmdResult<T> {
    let tx = worker_tx(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (reply, rx) = mpsc::channel();
        tx.send(make(reply))
            .map_err(|_| ui_error("not-connected", "connection closed"))?;
        rx.recv()
            .map_err(|_| ui_error("not-connected", "connection closed"))
    })
    .await
    .map_err(|e| ui_error("internal", e.to_string()))?
}

// ---------------------------------------------------------------------------------------------
// Ports

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortInfo {
    name: String,
    description: Option<String>,
    /// `ftdi`, `ftdi-disabled` (PID 0000: a counterfeit chip disabled by the FTDI driver),
    /// `ch340`, `pl2303`, `usb` (other USB chip) or `null` (not a USB port).
    chip: Option<&'static str>,
    vid: Option<u16>,
    pid: Option<u16>,
}

fn chip_of(vid: u16, pid: u16) -> &'static str {
    match (vid, pid) {
        (0x0403, 0x0000) => "ftdi-disabled",
        (0x0403, _) => "ftdi",
        (0x1A86, _) => "ch340",
        (0x067B, _) => "pl2303",
        _ => "usb",
    }
}

#[tauri::command]
pub fn list_ports() -> Vec<PortInfo> {
    let mut ports: Vec<PortInfo> = serialport::available_ports()
        .unwrap_or_default()
        .into_iter()
        .map(|p| match p.port_type {
            serialport::SerialPortType::UsbPort(u) => PortInfo {
                name: p.port_name,
                description: u.product.or(u.manufacturer),
                chip: Some(chip_of(u.vid, u.pid)),
                vid: Some(u.vid),
                pid: Some(u.pid),
            },
            _ => PortInfo {
                name: p.port_name,
                description: None,
                chip: None,
                vid: None,
                pid: None,
            },
        })
        .collect();
    ports.sort_by_key(|p| p.chip != Some("ftdi"));
    ports
}

// ---------------------------------------------------------------------------------------------
// Connect

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectOptions {
    /// `auto` or a protocol id (`iso14230-fast`, `iso14230-slow`, `iso9141`).
    protocol: String,
    /// `break` or `zero-byte`.
    wake: String,
    trace: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParamInfo {
    id: &'static str,
    pid: u8,
    unit: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EcuInfo {
    address: Ecu,
    pids: Vec<u8>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectInfo {
    source: String,
    simulated: bool,
    protocol: &'static str,
    key_bytes: String,
    echo: bool,
    /// The ECU whose data is shown (most supported PIDs).
    ecu: Ecu,
    ecus: Vec<EcuInfo>,
    o2_layout: &'static str,
    params: Vec<ParamInfo>,
    vin: Option<String>,
    calids: Vec<String>,
    cvns: Vec<String>,
    /// The ECU lists CVNs (`09 06`) among its vehicle information, even if none came back yet.
    cvn_advertised: bool,
    /// PID 1C: which OBD requirements the ECU was built to (SAE J1979 table), as sent.
    obd_standard: Option<u8>,
    /// PID 13 (or 1D): the oxygen sensors present, as `B1S1`…; `None` if neither is supported.
    o2_sensors: Option<Vec<String>>,
    trace_file: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    stage: &'static str,
}

fn open_link(app: &AppHandle, source: &str, trace: bool) -> CmdResult<(BoxLink, Option<String>)> {
    let link: BoxLink = if source == SIMULATOR {
        Box::new(DemoLink::new())
    } else {
        Box::new(SerialLink::open(source).map_err(|e| ui_error("port", format!("{source}: {e}")))?)
    };
    if !trace {
        return Ok((link, None));
    }
    let dir = files::app_dir(app, LOGS_DIR)?;
    let name = format!("{}.txt", Local::now().format("%Y-%m-%d %H-%M-%S"));
    let file = File::create(dir.join(&name)).map_err(|e| ui_error("files", e.to_string()))?;
    let mut traced = TraceLink::new(link, BufWriter::new(file));
    traced.note(&format!("Shindan {APP_VERSION}, {source}"));
    Ok((Box::new(traced), Some(name)))
}

#[tauri::command]
pub async fn connect(
    app: AppHandle,
    state: State<'_, AppState>,
    source: String,
    options: ConnectOptions,
) -> CmdResult<ConnectInfo> {
    close_worker(&state);
    let order: Vec<Protocol> = match Protocol::from_id(&options.protocol) {
        Some(p) => vec![p],
        None => vec![Protocol::Kwp2000Fast, Protocol::Kwp2000Slow, Protocol::Iso9141],
    };
    let wake = Wake::from_id(&options.wake).unwrap_or(Wake::Break);
    let attempt = format!("{source}, protocol {}, wake-up {}", options.protocol, wake.id());
    applog::write(&format!("connect: {attempt}"));
    let (link, trace_file) = open_link(&app, &source, options.trace).inspect_err(|e| {
        applog::write(&format!("connect failed: {}", e.message));
    })?;
    let app2 = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let progress = |stage| {
            let _ = app2.emit("progress", Progress { stage });
        };
        progress("wake");
        let (mut client, session) = Client::connect(link, &order, wake, Timing::default())?;
        progress("pids");
        let supported = client.supported(0x01)?;
        let ecu = supported
            .iter()
            .max_by_key(|(_, s)| s.len())
            .map(|(e, _)| *e)
            .or(Some(session.ecu));
        let empty = BTreeSet::new();
        let main = ecu.and_then(|e| supported.get(&e)).unwrap_or(&empty);
        let layout = Client::<BoxLink>::o2_layout(main);
        progress("info");
        // Vehicle information is optional (mode 09 before 2005): a failure here is logged and
        // does not stop the connection.
        let logged = |what: &str, e: kline::Error| applog::write(&format!("{what} failed: {e}"));
        let infos = client.vehicle_info_supported().unwrap_or_else(|e| {
            logged("09 00", e);
            Default::default()
        });
        let main_of =
            |m: BTreeMap<Ecu, Vec<String>>| ecu.and_then(|e| m.get(&e).cloned()).unwrap_or_default();
        let vin = if infos.contains(&0x02) {
            match client.vin() {
                Ok(m) => ecu.and_then(|e| m.get(&e).cloned()),
                Err(e) => {
                    logged("VIN", e);
                    None
                }
            }
        } else {
            None
        };
        let calids = if infos.contains(&0x04) {
            client.calibration_ids().map(main_of).unwrap_or_else(|e| {
                logged("calibration IDs", e);
                Vec::new()
            })
        } else {
            Vec::new()
        };
        let cvns = if infos.contains(&0x06) {
            client.cvns().map(main_of).unwrap_or_else(|e| {
                logged("CVN", e);
                Vec::new()
            })
        } else {
            Vec::new()
        };
        let one_byte = |client: &mut Client<BoxLink>, pid: u8| -> Option<u8> {
            if !main.contains(&pid) {
                return None;
            }
            match client.current(pid) {
                Ok(a) => a
                    .iter()
                    .find(|a| a.ecu == ecu.flatten().or(a.ecu))
                    .and_then(|a| a.data.first().copied()),
                Err(e) => {
                    logged(&format!("01 {pid:02X}"), e);
                    None
                }
            }
        };
        let obd_standard = one_byte(&mut client, 0x1C);
        // PID 13: bits 0-3 bank 1 sensors 1-4, bits 4-7 bank 2. PID 1D: two sensors per bank, 4 banks.
        let o2_sensors = if let Some(b) = one_byte(&mut client, 0x13) {
            Some(
                (0..8)
                    .filter(|i| b & (1 << i) != 0)
                    .map(|i| format!("B{}S{}", i / 4 + 1, i % 4 + 1))
                    .collect(),
            )
        } else {
            one_byte(&mut client, 0x1D).map(|b| {
                (0..8)
                    .filter(|i| b & (1 << i) != 0)
                    .map(|i| format!("B{}S{}", i / 2 + 1, i % 2 + 1))
                    .collect()
            })
        };
        let params = all_params(layout)
            .into_iter()
            .filter(|p| main.contains(&p.pid))
            .map(|p| ParamInfo {
                id: p.id,
                pid: p.pid,
                unit: p.unit,
            })
            .collect();
        let info = ConnectInfo {
            simulated: source == SIMULATOR,
            source,
            protocol: session.protocol.id(),
            key_bytes: format!("{:02X} {:02X}", session.key_bytes[0], session.key_bytes[1]),
            echo: session.echo,
            ecu: ecu.flatten(),
            ecus: supported
                .iter()
                .map(|(a, s)| EcuInfo {
                    address: *a,
                    pids: s.iter().copied().collect(),
                })
                .collect(),
            o2_layout: recording::layout_id(layout),
            params,
            vin,
            calids,
            cvns,
            cvn_advertised: infos.contains(&0x06),
            obd_standard,
            o2_sensors,
            trace_file,
        };
        Ok::<_, UiError>((client, info, session))
    })
    .await
    .map_err(|e| ui_error("internal", e.to_string()))
    .and_then(|r| r);
    let (client, info, session) = match result {
        Ok(ok) => ok,
        Err(e) => {
            // The error says what each wake-up attempt heard (K-10): keep it for later.
            applog::write(&format!("connect failed ({attempt}): {}", e.message));
            return Err(e);
        }
    };
    applog::write(&format!(
        "connected: {}, key bytes {}, echo {}, ECU {}, {} values, VIN {}, CALID {}, CVN {}{}",
        info.protocol,
        info.key_bytes,
        if info.echo { "yes" } else { "no" },
        info.ecu.map_or("?".into(), |a| format!("{a:02X}")),
        info.params.len(),
        info.vin.as_deref().unwrap_or("—"),
        info.calids.join(" "),
        info.cvns.join(" "),
        info.trace_file
            .as_deref()
            .map(|f| format!(", exchange log {f}"))
            .unwrap_or_default(),
    ));

    let (tx, rx) = mpsc::channel();
    let ctx = Context {
        app: app.clone(),
        info: info.clone(),
        layout: recording::layout_of(info.o2_layout),
        protocol: session.protocol,
        wake,
        key_bytes: session.key_bytes,
        recording: state.recording.clone(),
        probe_stop: state.probe_stop.clone(),
        consult_stop: state.consult_stop.clone(),
    };
    let join = std::thread::Builder::new()
        .name("k-line".into())
        .spawn(move || run(client, rx, ctx))
        .map_err(|e| ui_error("internal", e.to_string()))?;
    *state
        .worker
        .lock()
        .map_err(|_| ui_error("internal", "state lock"))? = Some(Worker { tx, join });
    Ok(info)
}

fn close_worker(state: &State<'_, AppState>) -> Option<String> {
    let worker = state.worker.lock().ok()?.take()?;
    let (reply, rx) = mpsc::channel();
    let file = if worker.tx.send(Cmd::Close(reply)).is_ok() {
        rx.recv_timeout(Duration::from_secs(5)).ok().flatten()
    } else {
        None
    };
    let _ = worker.join.join();
    file
}

#[tauri::command]
pub async fn disconnect(state: State<'_, AppState>) -> CmdResult<Option<String>> {
    Ok(close_worker(&state))
}

// ---------------------------------------------------------------------------------------------
// Codes

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Value {
    id: &'static str,
    unit: &'static str,
    value: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FreezeInfo {
    dtc: Option<String>,
    values: Vec<Value>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EcuCodes {
    address: Ecu,
    stored: Vec<String>,
    pending: Vec<String>,
    /// This ECU answered the request for confirmed (mode 03) / pending (mode 07) codes. An empty
    /// list without an answer is "unknown", not "no codes".
    stored_answered: bool,
    pending_answered: bool,
    readiness: Option<Readiness>,
    freeze: Option<FreezeInfo>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodesInfo {
    read_at: String,
    ecus: Vec<EcuCodes>,
}

#[tauri::command]
pub async fn read_codes(state: State<'_, AppState>) -> CmdResult<CodesInfo> {
    ask(state, Cmd::ReadCodes).await?
}

fn read_all_codes<L: Link>(client: &mut Client<L>, layout: O2Layout) -> CmdResult<CodesInfo> {
    let stored = client.dtcs(false)?;
    let pending = client.dtcs(true)?;
    let readiness = client.readiness()?;
    let freeze = client.freeze_frame()?;
    let mut ecus: BTreeMap<Ecu, EcuCodes> = BTreeMap::new();
    for (a, codes) in stored {
        let e = ecu_entry(&mut ecus, a);
        e.stored = codes.iter().map(|c| c.code()).collect();
        e.stored_answered = true;
    }
    for (a, codes) in pending {
        let e = ecu_entry(&mut ecus, a);
        e.pending = codes.iter().map(|c| c.code()).collect();
        e.pending_answered = true;
    }
    for (a, r) in readiness {
        ecu_entry(&mut ecus, a).readiness = Some(r);
    }
    for f in freeze {
        let values = f
            .values
            .iter()
            .flat_map(|(&pid, data)| {
                params_of(pid, layout).into_iter().filter_map(move |p| {
                    p.decode(data).map(|value| Value {
                        id: p.id,
                        unit: p.unit,
                        value,
                    })
                })
            })
            .collect();
        ecu_entry(&mut ecus, f.ecu).freeze = Some(FreezeInfo {
            dtc: f.dtc.map(|d| d.code()),
            values,
        });
    }
    Ok(CodesInfo {
        read_at: Local::now().format("%H:%M:%S").to_string(),
        ecus: ecus.into_values().collect(),
    })
}

fn ecu_entry(m: &mut BTreeMap<Ecu, EcuCodes>, a: Ecu) -> &mut EcuCodes {
    m.entry(a).or_insert_with(|| EcuCodes {
        address: a,
        stored: Vec::new(),
        pending: Vec::new(),
        stored_answered: false,
        pending_answered: false,
        readiness: None,
        freeze: None,
    })
}

// ---------------------------------------------------------------------------------------------
// Live data

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveOptions {
    pids: Vec<u8>,
    record: bool,
}

#[tauri::command]
pub async fn start_live(state: State<'_, AppState>, options: LiveOptions) -> CmdResult<Option<String>> {
    ask(state, move |reply| Cmd::StartLive {
        pids: options.pids,
        record: options.record,
        reply,
    })
    .await?
}

#[tauri::command]
pub async fn stop_live(state: State<'_, AppState>) -> CmdResult<Option<String>> {
    ask(state, Cmd::StopLive).await
}

// ---------------------------------------------------------------------------------------------
// Clearing codes (O-6)

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearedEcu {
    address: Ecu,
    /// `None`: cleared; otherwise the refusal code (`22`: conditions not correct).
    refused: Option<u8>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearInfo {
    ecus: Vec<ClearedEcu>,
    /// Codes read again right after.
    codes: Option<CodesInfo>,
}

/// C-10: Consult II live data — the chosen CIDs of [`consult::LIVE_CIDS`] read in turn until
/// [`consult_live_stop`]. Answers once the session is open (with the CSV file name, if recording);
/// samples come as `consult-sample`, the end as `consult-live-ended`. OBD comes back afterwards.
#[tauri::command]
pub async fn consult_live_start(
    state: State<'_, AppState>,
    cids: Vec<String>,
    record: bool,
    unit: Option<String>,
) -> CmdResult<Option<String>> {
    // C-14/C-15: the transmission and AWD ECUs (research mode in the interface), standing or driving.
    let ecu = match unit.as_deref() {
        None => consult::ECM,
        Some("tcm") => consult::TCM,
        Some("awd") => consult::AWD,
        // C-18: the ABS, car standing only (research mode in the interface).
        Some("abs") => consult::ABS,
        Some(other) => return Err(ui_error("cid-range", format!("no live data for {other}"))),
    };
    let (_, allowed) = consult::live_list(ecu).ok_or_else(|| ui_error("cid-range", "no live list"))?;
    let mut list = Vec::new();
    for c in &cids {
        match u16::from_str_radix(c, 16) {
            Ok(x) if allowed.contains(&x) => list.push(x),
            _ => return Err(ui_error("cid-range", format!("not on the live list: {c}"))),
        }
    }
    if list.is_empty() {
        return Err(ui_error("cid-range", "no CIDs chosen"));
    }
    state.consult_stop.store(false, Ordering::SeqCst);
    ask(state, move |reply| Cmd::ConsultLive(ecu, list, record, reply)).await?
}

/// Name of an ECU in logs and file names.
fn unit_name(ecu: u8) -> &'static str {
    match ecu {
        consult::TCM => "TCM",
        consult::ABS => "ABS",
        consult::AWD => "AWD",
        _ => "ECM",
    }
}

#[tauri::command]
pub fn consult_live_stop(state: State<'_, AppState>) {
    state.consult_stop.store(true, Ordering::SeqCst);
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ConsultSample {
    /// Milliseconds since Consult live data started.
    t: u64,
    cid: u16,
    data: Vec<u8>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ConsultLiveEnded {
    file: Option<String>,
    error: Option<UiError>,
}

/// Consult live data. The first silence or malformed answer ends it (since 0.20.0): nothing more is
/// sent, not even `82`, and OBD is not woken again by itself. Returns true then: the worker ends
/// the connection, and the user connects again once the car is checked.
fn run_consult_live<L: Link>(
    client: &mut Client<L>,
    ctx: &Context,
    ecu: u8,
    cids: Vec<u16>,
    record: bool,
    reply: Sender<CmdResult<Option<String>>>,
) -> bool {
    // C-14/C-15: the TCM and AWD ECU standing or driving (docs/protocol.md §11.16). C-18: the ABS
    // only with the car standing, checked over OBD before anything goes to the ABS.
    if ecu == consult::ABS {
        let refused = match vehicle_speed(client, ctx) {
            Some(0) => None,
            Some(v) => Some(format!("{v} km/h")),
            None => Some("no speed from OBD".into()),
        };
        if let Some(why) = refused {
            let _ = reply.send(Err(ui_error("not-standing", why)));
            return false;
        }
    }
    let unit = if ecu == consult::ECM {
        String::new()
    } else {
        format!(" {}", unit_name(ecu))
    };
    let opened = consult::open_live(client.bus_mut(), ctx.wake, ecu);
    let mut csv = None;
    let mut path = None;
    let mut file = match &opened {
        Ok(Some(_)) if record => {
            let name = format!("{}{unit} live.csv", Local::now().format("%Y-%m-%d %H-%M-%S"));
            let full = files::app_dir(&ctx.app, CONSULT_DIR).map(|d| d.join(&name));
            match full.and_then(|p| {
                File::create(&p)
                    .map(|f| (f, p))
                    .map_err(|e| ui_error("files", e.to_string()))
            }) {
                Ok((f, p)) => {
                    path = Some(p);
                    let mut w = BufWriter::new(f);
                    let _ = writeln!(w, "t_ms;cid;data;status");
                    csv = Some(w);
                    Some(name)
                }
                Err(e) => {
                    applog::write(&format!("Consult live: recording failed: {}", e.message));
                    None
                }
            }
        }
        _ => None,
    };
    let (session, start_err) = match opened {
        Ok(Some(l)) => {
            applog::write(&format!(
                "Consult II{unit} live data: {} CIDs, tester {:02X}{}",
                cids.len(),
                l.tester,
                file.as_deref()
                    .map(|f| format!(", recording {f}"))
                    .unwrap_or_default()
            ));
            let _ = reply.send(Ok(file.clone()));
            (Some(l), None)
        }
        Ok(None) => (
            None,
            Some(ui_error(
                "no-answer",
                format!("the {} did not answer Consult II", unit_name(ecu)),
            )),
        ),
        Err(e) => (None, Some(e.into())),
    };
    let mut error = None;
    if let Some(e) = start_err {
        applog::write(&format!("Consult II{unit} live data: {}", e.message));
        let _ = reply.send(Err(e));
    } else if let Some(mut live) = session {
        let start = Instant::now();
        let mut written = 0usize;
        let mut active = cids.clone();
        // Since 0.28.0 live data reconnects (docs/protocol.md §11.12): a bad answer to a CID of a
        // list read many times on the car is most likely a glitch on the line while driving. The
        // session is opened again (with the ID check); too many glitches in a row stop the run.
        let mut glitches: Vec<Instant> = Vec::new();
        let mut abs_moving = false;
        'run: loop {
            if active.is_empty() {
                break 'run;
            }
            for cid in active.clone() {
                if ctx.consult_stop.load(Ordering::SeqCst) {
                    break 'run;
                }
                let t = start.elapsed().as_millis() as u64;
                match consult::read_live(client.bus_mut(), &live, cid) {
                    Ok(consult::Reply::Positive(data)) => {
                        if let Some(w) = csv.as_mut() {
                            let hex: String = data.iter().map(|b| format!("{b:02X}")).collect();
                            let _ = writeln!(w, "{t};{cid:04X};{hex};ok");
                            written += 1;
                        }
                        // C-18: a wheel turning ends ABS live data at once (with `82`).
                        let moving = ecu == consult::ABS
                            && consult::ABS_WHEEL_CIDS.contains(&cid)
                            && data.first().is_some_and(|&v| v > 0);
                        let _ = ctx.app.emit("consult-sample", ConsultSample { t, cid, data });
                        if moving {
                            abs_moving = true;
                            error = Some(ui_error(
                                "consult-abs-moving",
                                format!("CID {cid:04X} above 0 km/h"),
                            ));
                            break 'run;
                        }
                    }
                    Ok(consult::Reply::Negative(code)) => {
                        // Gaps stay in the recording: a refusal is not a value. A refused CID is
                        // not asked again in this run.
                        if let Some(w) = csv.as_mut() {
                            let _ = writeln!(w, "{t};{cid:04X};;refused {code:02X}");
                            written += 1;
                        }
                        active.retain(|&c| c != cid);
                    }
                    other => {
                        if let Some(w) = csv.as_mut() {
                            let why = match &other {
                                Ok(consult::Reply::Failed(_)) => "failed",
                                Ok(_) => "no answer",
                                Err(_) => "line error",
                            };
                            let _ = writeln!(w, "{t};{cid:04X};;{why}");
                            written += 1;
                        }
                        let now = Instant::now();
                        glitches.retain(|g| now.duration_since(*g) < LIVE_GLITCH_WINDOW);
                        glitches.push(now);
                        let what = format!("the {} gave no valid answer to CID {cid:04X}", unit_name(ecu));
                        // C-18: the ABS gets no reconnect; the first bad answer ends the run.
                        if ecu == consult::ABS {
                            error = Some(ui_error("consult-live-abort", what));
                            break 'run;
                        }
                        if glitches.len() > LIVE_GLITCHES {
                            error = Some(ui_error(
                                "consult-live-abort",
                                format!("{what}; {LIVE_GLITCHES} reconnects within a minute already"),
                            ));
                            break 'run;
                        }
                        applog::write(&format!("Consult II{unit} live data: {what}; reconnecting"));
                        match reopen_live(client, ctx, ecu) {
                            Some(l) => {
                                applog::write(&format!("Consult II{unit} live data: reconnected"));
                                live = l;
                            }
                            None => {
                                error = Some(ui_error(
                                    "consult-live-abort",
                                    format!("{what}; reconnecting failed"),
                                ));
                                break 'run;
                            }
                        }
                    }
                }
            }
        }
        consult::close_live(client.bus_mut(), &live, error.is_none() || abs_moving);
        if let Some(mut w) = csv.take() {
            let _ = w.flush();
            drop(w);
            // Stopped before the first value: no file with a header only.
            if written == 0 {
                if let Some(p) = path.take() {
                    let _ = std::fs::remove_file(p);
                }
                file = None;
            }
        }
        applog::write(&format!(
            "Consult II{unit} live data stopped{}",
            error
                .as_ref()
                .map(|e| format!(": {}", e.message))
                .unwrap_or_default()
        ));
    }
    // OBD again, as after a probe, also after a stopped run (since 0.28.0).
    let mut back = false;
    for _ in 0..3 {
        if client
            .reconnect(ctx.protocol, ctx.wake, ctx.key_bytes, ctx.info.ecu)
            .is_ok()
        {
            back = true;
            break;
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    if !back {
        applog::write("Consult II live data: OBD did not come back");
        error.get_or_insert(ui_error("no-answer", "OBD did not come back after Consult II"));
    }
    let _ = ctx
        .app
        .emit("consult-live-ended", ConsultLiveEnded { file, error });
    !back
}

/// Live data: how many reconnects a minute before a run stops.
const LIVE_GLITCHES: usize = 5;
const LIVE_GLITCH_WINDOW: Duration = Duration::from_secs(60);

/// Opens the live session again after a bad answer: no `82` on a session that may be gone, then the
/// same wake-up and ID check as at the start, three tries.
fn reopen_live<L: Link>(client: &mut Client<L>, ctx: &Context, ecu: u8) -> Option<consult::Live> {
    for _ in 0..3 {
        client.bus_mut().close();
        client.bus_mut().link_mut().sleep(consult::SESSION_END);
        if let Ok(Some(l)) = consult::open_live(client.bus_mut(), ctx.wake, ecu) {
            return Some(l);
        }
    }
    None
}

/// CVN once more (O-9): SAE J1979 lets an ECU take a while to compute it, and a tester ask again
/// meanwhile. `09 06` once a second, for 30 s at most, until the ECU being read gives one.
#[tauri::command]
pub async fn read_cvn(state: State<'_, AppState>) -> CmdResult<Vec<String>> {
    ask(state, Cmd::Cvn).await?
}

const CVN_WAIT: Duration = Duration::from_secs(30);

fn read_cvn_patiently<L: Link>(client: &mut Client<L>, ctx: &Context) -> CmdResult<Vec<String>> {
    let start = Instant::now();
    let mut tries = 0;
    loop {
        tries += 1;
        let got = client.cvns()?.remove(&ctx.info.ecu).filter(|l| !l.is_empty());
        if let Some(list) = got {
            applog::write(&format!("CVN after {tries} tries: {}", list.join(" ")));
            return Ok(list);
        }
        if start.elapsed() + Duration::from_secs(1) > CVN_WAIT {
            applog::write(&format!("CVN: no answer in {tries} tries"));
            return Ok(Vec::new());
        }
        std::thread::sleep(Duration::from_secs(1));
    }
}

/// One mode 06 result, as the ECU gave it (O-8).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestInfo {
    ecu: Option<u8>,
    tid: u8,
    cid: u8,
    value: u16,
    limit: u16,
    /// The limit is a minimum (bit 7 of the CID); otherwise a maximum.
    min: bool,
    /// The value is on the right side of the limit.
    within: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestsInfo {
    /// Test IDs each ECU listed as supported; empty when no ECU answers mode 06.
    supported: Vec<(Option<u8>, Vec<u8>)>,
    results: Vec<TestInfo>,
    /// The report in `Documents\Shindan\Tests`.
    file: String,
    read_at: String,
}

/// Mode 06 (O-7, O-8): the results of the tests the ECU ran by itself. Not while live data runs.
#[tauri::command]
pub async fn read_tests(state: State<'_, AppState>) -> CmdResult<TestsInfo> {
    ask(state, Cmd::Tests).await?
}

fn read_test_results<L: Link>(client: &mut Client<L>, ctx: &Context) -> CmdResult<TestsInfo> {
    let tests = match client.test_results() {
        Ok(t) => t,
        Err(e) => {
            applog::write(&format!("test results: {e}"));
            return Err(e.into());
        }
    };
    let now = Local::now();
    let mut text = format!(
        "Shindan {} - on-board test results, OBD mode 06\r\nTime: {}\r\nOBD: {}, key bytes {}, ECU {}\r\n\r\n",
        env!("CARGO_PKG_VERSION"),
        now.to_rfc3339_opts(chrono::SecondsFormat::Secs, false),
        ctx.info.protocol,
        ctx.info.key_bytes,
        ctx.info.ecu.map_or("?".into(), |a| format!("{a:02X}")),
    );
    let hex = |e: Option<u8>| e.map_or("--".into(), |a| format!("{a:02X}"));
    if tests.supported.is_empty() {
        text.push_str("No ECU answered 06 00.\r\n");
    }
    for (ecu, tids) in &tests.supported {
        let list: Vec<String> = tids.iter().map(|t| format!("{t:02X}")).collect();
        text.push_str(&format!(
            "ECU {}: supported TIDs {}\r\n",
            hex(*ecu),
            list.join(" ")
        ));
    }
    text.push_str("\r\nECU TID CID  value limit  (bytes as received after 46)\r\n");
    for r in &tests.results {
        text.push_str(&format!(
            "{}  {:02X}  {:02X}  {:5} {:5}  {} {}  46 {:02X} {:02X} {:02X} {:02X} {:02X} {:02X}\r\n",
            hex(r.ecu),
            r.tid,
            r.cid,
            r.value,
            r.limit,
            if r.limit_is_min() { "min" } else { "max" },
            if r.within() { "within" } else { "OUTSIDE" },
            r.tid,
            r.cid,
            r.value >> 8,
            r.value & 0xFF,
            r.limit >> 8,
            r.limit & 0xFF,
        ));
    }
    let name = format!("{}.txt", now.format("%Y-%m-%d %H-%M-%S"));
    let path = files::app_dir(&ctx.app, TESTS_DIR)?.join(&name);
    std::fs::write(&path, text).map_err(|e| ui_error("files", e.to_string()))?;
    let outside = tests.results.iter().filter(|r| !r.within()).count();
    applog::write(&format!(
        "test results: {} TIDs, {} results, {outside} outside the limit, report {name}",
        tests.supported.values().map(|s| s.len()).sum::<usize>(),
        tests.results.len()
    ));
    Ok(TestsInfo {
        supported: tests
            .supported
            .iter()
            .map(|(e, s)| (*e, s.iter().copied().collect()))
            .collect(),
        results: tests
            .results
            .iter()
            .map(|r| TestInfo {
                ecu: r.ecu,
                tid: r.tid,
                cid: r.cid,
                value: r.value,
                limit: r.limit,
                min: r.limit_is_min(),
                within: r.within(),
            })
            .collect(),
        file: name,
        read_at: now.format("%H:%M:%S").to_string(),
    })
}

/// Vehicle speed from `01 0D` of the ECU being read: exactly one byte, anything else is not a speed.
fn vehicle_speed<L: Link>(client: &mut Client<L>, ctx: &Context) -> Option<u8> {
    client.current(0x0D).ok().and_then(|answers| {
        answers
            .iter()
            .find(|a| a.ecu == ctx.info.ecu)
            .and_then(|a| match a.data[..] {
                [v] => Some(v),
                _ => None,
            })
    })
}

/// Engine speed of the ECU being read, from `01 0C`; `None` when it does not answer.
fn engine_rpm<L: Link>(client: &mut Client<L>, ctx: &Context) -> Option<u32> {
    client.current(0x0C).ok().and_then(|answers| {
        answers
            .iter()
            .find(|a| a.ecu == ctx.info.ecu)
            .and_then(|a| match a.data[..] {
                // Exactly two bytes; any raw value above zero counts as turning.
                [hi, lo] => Some((u32::from(hi) << 8 | u32::from(lo)).div_ceil(4)),
                _ => None,
            })
    })
}

/// Mode 04, after the user confirmed it in the interface. Not while live data runs.
#[tauri::command]
pub async fn clear_codes(state: State<'_, AppState>) -> CmdResult<ClearInfo> {
    ask(state, Cmd::ClearCodes).await?
}

fn clear_and_reread<L: Link>(client: &mut Client<L>, ctx: &Context) -> CmdResult<ClearInfo> {
    let layout = ctx.layout;
    // The manual clears with the ignition on and the engine stopped [EC p. EC-80, EC-81] (O-6).
    match engine_rpm(client, ctx) {
        Some(0) => {}
        Some(r) => return Err(ui_error("engine-running-clear", format!("{r} rpm"))),
        None => return Err(ui_error("engine-running-clear", "no rpm from OBD")),
    }
    applog::write("clear codes (mode 04): confirmed by the user");
    let answers = client.clear_codes()?;
    applog::write(&format!(
        "clear codes: {}",
        if answers.is_empty() {
            "no answer".to_string()
        } else {
            answers
                .iter()
                .map(|(ecu, c)| {
                    let a = ecu.map_or("?".into(), |a| format!("{a:02X}"));
                    match c {
                        Cleared::Yes => format!("ECU {a} cleared"),
                        Cleared::Refused(code) => format!("ECU {a} refused ({code:02X})"),
                    }
                })
                .collect::<Vec<_>>()
                .join("; ")
        }
    ));
    let ecus = answers
        .into_iter()
        .map(|(address, c)| ClearedEcu {
            address,
            refused: match c {
                Cleared::Yes => None,
                Cleared::Refused(code) => Some(code),
            },
        })
        .collect();
    // The ECU may need a moment; codes that cannot be read now are read on the next press.
    let codes = read_all_codes(client, layout).ok();
    Ok(ClearInfo { ecus, codes })
}

// ---------------------------------------------------------------------------------------------
// Consult II probe (docs/protocol.md §11)

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeInfo {
    /// Report file name in `Consult II\`.
    file: String,
    answered: bool,
    ecu_id: Option<String>,
    /// Local identifiers that answered.
    local_ids: usize,
    /// CIDs the bitmaps listed (C-11).
    listed: usize,
    /// Listed CIDs that answered.
    cids: usize,
    /// The probe: `short`, `bitmaps`, `tcm`, `abs` or `awd`.
    kind: &'static str,
    /// `complete`, `stopped`, `ecu-silent` or `port`.
    end: &'static str,
    /// The last common identifier asked, hex.
    last_cid: Option<String>,
    /// CIDs after which the ECU restarted; skipped, the probe went on.
    restarts: Vec<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProbeProgress {
    done: usize,
    total: usize,
}

/// `kind`: "short" (C-1…C-6), "bitmaps" (C-11), "tcm" (C-12), "abs" or "awd" (C-13); with "-full",
/// the research variants (docs/protocol.md §11.12).
#[tauri::command]
pub async fn consult_probe(state: State<'_, AppState>, kind: String) -> CmdResult<ProbeInfo> {
    // An unknown name is refused, never taken for another probe.
    let kind = match kind.as_str() {
        "short" => consult::Kind::Short,
        "short-full" => consult::Kind::ShortFull,
        "bitmaps" => consult::Kind::Bitmaps,
        "tcm" => consult::Kind::Unit(consult::TCM, false),
        "abs" => consult::Kind::Unit(consult::ABS, false),
        "awd" => consult::Kind::Unit(consult::AWD, false),
        "tcm-full" => consult::Kind::Unit(consult::TCM, true),
        "abs-full" => consult::Kind::Unit(consult::ABS, true),
        "awd-full" => consult::Kind::Unit(consult::AWD, true),
        other => return Err(ui_error("internal", format!("unknown probe {other}"))),
    };
    state.probe_stop.store(false, Ordering::SeqCst);
    ask(state, move |reply| Cmd::Probe(kind, reply)).await?
}

/// C-16 (research mode in the interface): one ECU's own fault codes with `A3`.
#[tauri::command]
pub async fn consult_codes(state: State<'_, AppState>, unit: String) -> CmdResult<UnitCodes> {
    let ecu = match unit.as_str() {
        "ecm" => consult::ECM,
        "tcm" => consult::TCM,
        "awd" => consult::AWD,
        "abs" => consult::ABS,
        other => return Err(ui_error("internal", format!("unknown unit {other}"))),
    };
    ask(state, move |reply| Cmd::ConsultCodes(ecu, reply)).await?
}

/// C-19 (research mode in the interface): clear one unit's own codes over Consult, after the user
/// confirmed it. Not the ECM (OBD `04` clears it).
#[tauri::command]
pub async fn consult_clear(state: State<'_, AppState>, unit: String) -> CmdResult<UnitClear> {
    let ecu = match unit.as_str() {
        "tcm" => consult::TCM,
        "awd" => consult::AWD,
        "abs" => consult::ABS,
        other => return Err(ui_error("internal", format!("no Consult clearing for {other}"))),
    };
    ask(state, move |reply| Cmd::ConsultClear(ecu, reply)).await?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnitClear {
    unit: String,
    answered: bool,
    /// Codes before, `None` when the answer did not split into records or there was none.
    before: Option<Vec<UnitCode>>,
    /// `54` came back.
    cleared: bool,
    /// `7F 14 xx`: the code.
    refused: Option<u8>,
    /// The answer to `14` as received, or why there was none.
    clear_raw: Option<String>,
    after: Option<Vec<UnitCode>>,
    report: String,
}

fn unit_codes(list: &Option<(u8, Vec<Vec<u8>>)>) -> Option<Vec<UnitCode>> {
    list.as_ref().map(|(_, records)| {
        records
            .iter()
            .map(|r| UnitCode {
                code: consult::dtc_text(r[0], r[1]),
                bytes: hex(r),
            })
            .collect()
    })
}

fn reply_text(r: &Option<consult::Reply>, sid: u8) -> String {
    match r {
        Some(consult::Reply::Positive(d)) => hex(d),
        Some(consult::Reply::Negative(code)) => format!("7F {sid:02X} {code:02X}"),
        Some(consult::Reply::Failed(why)) => why.clone(),
        Some(consult::Reply::Silent) => "no answer".into(),
        None => "not sent".into(),
    }
}

/// C-19 with the manual's conditions: the car standing; the TCM with the engine stopped (AT-50),
/// the ABS and AWD ECU with the engine running after a restart (BRC-40, TF-44).
fn run_clear<L: Link>(client: &mut Client<L>, ctx: &Context, ecu: u8) -> (CmdResult<UnitClear>, bool) {
    match vehicle_speed(client, ctx) {
        Some(0) => {}
        Some(v) => return (Err(ui_error("not-standing", format!("{v} km/h"))), false),
        None => return (Err(ui_error("not-standing", "no speed from OBD")), false),
    }
    let rpm = engine_rpm(client, ctx);
    if ecu == consult::TCM {
        match rpm {
            Some(0) => {}
            Some(r) => return (Err(ui_error("engine-running-clear", format!("{r} rpm"))), false),
            None => return (Err(ui_error("engine-running-clear", "no rpm from OBD")), false),
        }
    } else {
        match rpm {
            Some(r) if r >= 400 => {}
            Some(r) => return (Err(ui_error("engine-stopped-clear", format!("{r} rpm"))), false),
            None => return (Err(ui_error("engine-stopped-clear", "no rpm from OBD")), false),
        }
    }
    let name = unit_name(ecu);
    applog::write(&format!("Consult II {name} clear (14): confirmed by the user"));
    let result = consult::clear_codes(client.bus_mut(), ctx.wake, ecu);
    let aborted = match &result {
        Ok(c) => matches!(c.end, consult::End::PortError(_)),
        Err(_) => false,
    };
    if !aborted {
        for _ in 0..3 {
            if client
                .reconnect(ctx.protocol, ctx.wake, ctx.key_bytes, ctx.info.ecu)
                .is_ok()
            {
                break;
            }
            std::thread::sleep(Duration::from_millis(500));
        }
    }
    let c = match result {
        Ok(c) => c,
        Err(e) => {
            applog::write(&format!("Consult II {name} clear: {e}"));
            return (Err(e.into()), false);
        }
    };
    let cleared = matches!(&c.clear, Some(consult::Reply::Positive(d)) if d.first() == Some(&0x54));
    let refused = match &c.clear {
        Some(consult::Reply::Negative(code)) => Some(*code),
        _ => None,
    };
    let before = unit_codes(&c.before_list);
    let after = unit_codes(&c.after_list);
    let list = |l: &Option<Vec<UnitCode>>| match l {
        Some(v) if v.is_empty() => "none".to_string(),
        Some(v) => v
            .iter()
            .map(|u| format!("{} ({})", u.code, u.bytes))
            .collect::<Vec<_>>()
            .join(", "),
        None => "not split into records".into(),
    };
    let mut text = format!(
        "Shindan {} - Consult II clearing (14), {name}\r\nTime: {}\r\nConfirmed by the user.\r\n\r\n",
        env!("CARGO_PKG_VERSION"),
        Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false),
    );
    text.push_str(&match c.tester {
        Some(t) => format!("session: ECU {ecu:02X}, tester {t:02X}\r\n"),
        None => "session: no answer\r\n".into(),
    });
    if c.tester.is_some() {
        text.push_str(&format!("A3 before -> {}\r\n", reply_text(&c.before, 0xA3)));
        text.push_str(&format!("codes before: {}\r\n", list(&before)));
        text.push_str(&format!("14 -> {}\r\n", reply_text(&c.clear, 0x14)));
        text.push_str(&format!("A3 after -> {}\r\n", reply_text(&c.after, 0xA3)));
        text.push_str(&format!("codes after: {}\r\n", list(&after)));
    }
    text.push_str(&format!("end: {:?}\r\n", c.end));
    let file = format!("{} {name} clear.txt", Local::now().format("%Y-%m-%d %H-%M-%S"));
    if let Ok(dir) = files::app_dir(&ctx.app, CONSULT_DIR) {
        let _ = std::fs::write(dir.join(&file), &text);
    }
    applog::write(&format!(
        "Consult II {name} clear (14): {}, report {file}",
        reply_text(&c.clear, 0x14)
    ));
    (
        Ok(UnitClear {
            unit: name.to_lowercase(),
            answered: c.tester.is_some(),
            before,
            cleared,
            refused,
            clear_raw: c.tester.map(|_| reply_text(&c.clear, 0x14)),
            after,
            report: file,
        }),
        aborted,
    )
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnitCode {
    /// SAE J2012 text of the first two bytes.
    code: String,
    /// The whole record as received.
    bytes: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnitCodes {
    unit: String,
    answered: bool,
    /// `7F A3 xx`: the code.
    refused: Option<u8>,
    /// The answer to `A3` as received.
    raw: Option<String>,
    /// `None`: the answer did not split into records.
    codes: Option<Vec<UnitCode>>,
    /// For the ECM: what OBD said just before, to compare.
    obd: Vec<String>,
    report: String,
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02X}")).collect::<Vec<_>>().join(" ")
}

/// C-16 with the probe gates (engine stopped, car standing) and the probe rule: after a silence
/// nothing more is sent and the connection ends.
fn run_codes<L: Link>(client: &mut Client<L>, ctx: &Context, ecu: u8) -> (CmdResult<UnitCodes>, bool) {
    match engine_rpm(client, ctx) {
        Some(0) => {}
        Some(r) => return (Err(ui_error("engine-running", format!("{r} rpm"))), false),
        None => return (Err(ui_error("engine-running", "no rpm from OBD")), false),
    }
    match vehicle_speed(client, ctx) {
        Some(0) => {}
        Some(v) => return (Err(ui_error("not-standing", format!("{v} km/h"))), false),
        None => return (Err(ui_error("not-standing", "no speed from OBD")), false),
    }
    let name = unit_name(ecu);
    // The ECM's codes over OBD first: what A3 should match.
    let mut obd = Vec::new();
    if ecu == consult::ECM {
        for (pending, label) in [(false, "confirmed"), (true, "pending")] {
            if let Ok(list) = client.dtcs(pending) {
                for (a, codes) in list {
                    if a == ctx.info.ecu {
                        obd.extend(codes.iter().map(|c| format!("{} ({label})", c.code())));
                    }
                }
            }
        }
    }
    applog::write(&format!("Consult II {name} codes (A3): start"));
    let result = consult::read_codes(client.bus_mut(), ctx.wake, ecu);
    let aborted = match &result {
        Ok(c) => matches!(c.end, consult::End::EcuSilent(_) | consult::End::PortError(_)),
        Err(_) => false,
    };
    if !aborted {
        for _ in 0..3 {
            if client
                .reconnect(ctx.protocol, ctx.wake, ctx.key_bytes, ctx.info.ecu)
                .is_ok()
            {
                break;
            }
            std::thread::sleep(Duration::from_millis(500));
        }
    }
    let c = match result {
        Ok(c) => c,
        Err(e) => {
            applog::write(&format!("Consult II {name} codes: {e}"));
            return (Err(e.into()), false);
        }
    };
    let (raw, refused) = match &c.reply {
        Some(consult::Reply::Positive(d)) => (Some(hex(d)), None),
        Some(consult::Reply::Negative(code)) => (Some(format!("7F A3 {code:02X}")), Some(*code)),
        Some(consult::Reply::Failed(why)) => (Some(why.clone()), None),
        Some(consult::Reply::Silent) | None => (None, None),
    };
    let codes = c.list.as_ref().map(|(_, records)| {
        records
            .iter()
            .map(|r| UnitCode {
                code: consult::dtc_text(r[0], r[1]),
                bytes: hex(r),
            })
            .collect::<Vec<_>>()
    });
    let mut text = format!(
        "Shindan {} - Consult II fault codes (A3), {name}\r\nTime: {}\r\n\r\n",
        env!("CARGO_PKG_VERSION"),
        Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false),
    );
    if ecu == consult::ECM {
        text.push_str(&format!(
            "OBD just before: {}\r\n",
            if obd.is_empty() {
                "no codes".into()
            } else {
                obd.join(", ")
            }
        ));
    }
    text.push_str(&match c.tester {
        Some(t) => format!("session: ECU {ecu:02X}, tester {t:02X}\r\n"),
        None => "session: no answer\r\n".into(),
    });
    if let Some(r) = &raw {
        text.push_str(&format!("A3 -> {r}\r\n"));
    } else if c.tester.is_some() {
        text.push_str("A3 -> no answer\r\n");
    }
    match &codes {
        Some(list) if list.is_empty() => text.push_str("codes: none\r\n"),
        Some(list) => {
            for u in list {
                text.push_str(&format!("code: {} ({})\r\n", u.code, u.bytes));
            }
        }
        None if c.reply.is_some() => {
            text.push_str("codes: the answer did not split into records; kept as is\r\n")
        }
        None => {}
    }
    text.push_str(&format!("end: {:?}\r\n", c.end));
    let file = format!("{} {name} codes.txt", Local::now().format("%Y-%m-%d %H-%M-%S"));
    if let Ok(dir) = files::app_dir(&ctx.app, CONSULT_DIR) {
        let _ = std::fs::write(dir.join(&file), &text);
    }
    applog::write(&format!(
        "Consult II {name} codes (A3): {}, report {file}",
        match (&codes, &raw) {
            (Some(l), _) => format!(
                "{} code(s){}",
                l.len(),
                if l.is_empty() {
                    String::new()
                } else {
                    format!(
                        ": {}",
                        l.iter().map(|u| u.code.as_str()).collect::<Vec<_>>().join(" ")
                    )
                }
            ),
            (None, Some(r)) => format!("answer {r}"),
            (None, None) if c.tester.is_some() => "no answer to A3".into(),
            _ => "no answer".into(),
        }
    ));
    (
        Ok(UnitCodes {
            unit: name.to_lowercase(),
            answered: c.tester.is_some(),
            refused,
            raw,
            codes,
            obd,
            report: file,
        }),
        aborted,
    )
}

/// The stop button of the probe: it ends after the request in flight and keeps the report.
#[tauri::command]
pub fn consult_stop(state: State<'_, AppState>) {
    state.probe_stop.store(true, Ordering::SeqCst);
}

/// OBD values right before the probe, to match Consult II bytes against later.
const SNAPSHOT_PIDS: [u8; 14] = [
    0x0C, 0x0D, 0x05, 0x0F, 0x10, 0x11, 0x04, 0x0E, 0x06, 0x07, 0x08, 0x09, 0x14, 0x15,
];

/// A probe; the flag is true when it ended on a silence or a port error: then OBD is not woken
/// again and the worker ends the connection.
fn run_probe<L: Link>(
    client: &mut Client<L>,
    ctx: &Context,
    kind: consult::Kind,
) -> (CmdResult<ProbeInfo>, bool) {
    match probe_inner(client, ctx, kind) {
        Ok((info, aborted)) => (Ok(info), aborted),
        Err(e) => (Err(e), false),
    }
}

fn probe_inner<L: Link>(
    client: &mut Client<L>,
    ctx: &Context,
    kind: consult::Kind,
) -> CmdResult<(ProbeInfo, bool)> {
    // Every probe only with the engine stopped (since 0.20.0 the short one too): an unknown
    // identifier might restart the ECU, and a restart at idle stalls the engine (2026-12-02).
    {
        match engine_rpm(client, ctx) {
            Some(0) => {}
            Some(r) => return Err(ui_error("engine-running", format!("{r} rpm"))),
            None => return Err(ui_error("engine-running", "no rpm from OBD")),
        }
    }
    // The other units, ABS above all, only with the car standing (C-13).
    if matches!(kind, consult::Kind::Unit(..)) {
        match vehicle_speed(client, ctx) {
            Some(0) => {}
            Some(v) => return Err(ui_error("not-standing", format!("{v} km/h"))),
            None => return Err(ui_error("not-standing", "no speed from OBD")),
        }
    }
    let what = match kind {
        consult::Kind::Short => "probe",
        consult::Kind::ShortFull => "full probe (research)",
        consult::Kind::Bitmaps => "bitmap probe",
        consult::Kind::Unit(consult::TCM, _) => "TCM probe",
        consult::Kind::Unit(consult::ABS, _) => "ABS probe",
        consult::Kind::Unit(..) => "AWD probe",
    };
    let mut text = format!(
        "Shindan {} - Consult II {what}\r\nTime: {}\r\nOBD: {}, key bytes {}, ECU {}\r\n\r\nOBD values just before:\r\n",
        env!("CARGO_PKG_VERSION"),
        Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false),
        ctx.info.protocol,
        ctx.info.key_bytes,
        ctx.info.ecu.map_or("?".into(), |a| format!("{a:02X}")),
    );
    for pid in SNAPSHOT_PIDS {
        let Ok(answers) = client.current(pid) else {
            continue;
        };
        for a in answers.iter().filter(|a| a.ecu == ctx.info.ecu) {
            let hex = a
                .data
                .iter()
                .map(|b| format!("{b:02X}"))
                .collect::<Vec<_>>()
                .join(" ");
            let values = params_of(pid, ctx.layout)
                .into_iter()
                .filter_map(|p| p.decode(&a.data).map(|v| format!("{} = {v:.2} {}", p.id, p.unit)))
                .collect::<Vec<_>>()
                .join(", ");
            text.push_str(&format!("  01 {pid:02X}: {hex}  ({values})\r\n"));
        }
    }
    applog::write(&format!("Consult II {what}: start"));
    let app = ctx.app.clone();
    let stop = ctx.probe_stop.clone();
    let probe = consult::probe_with(
        client.bus_mut(),
        ctx.wake,
        kind,
        &mut |done, total| {
            let _ = app.emit("probe-progress", ProbeProgress { done, total });
        },
        &|| stop.load(Ordering::SeqCst),
    );
    // A probe that ended on a silence or a port error may have restarted the ECU: nothing more is
    // sent, OBD is not woken again by itself (since 0.20.0). Otherwise OBD comes back as it was.
    let aborted = match &probe {
        Ok(p) => matches!(p.end, consult::End::EcuSilent(_) | consult::End::PortError(_)),
        Err(_) => true,
    };
    let mut back = false;
    if !aborted {
        for _ in 0..3 {
            if client
                .reconnect(ctx.protocol, ctx.wake, ctx.key_bytes, ctx.info.ecu)
                .is_ok()
            {
                back = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(500));
        }
    }
    let probe = match probe {
        Ok(p) => p,
        Err(e) => {
            applog::write(&format!("Consult II {what}: {e}"));
            return Err(e.into());
        }
    };
    text.push_str("\r\nConsult II:\r\n");
    text.push_str(&probe.to_text().replace('\n', "\r\n"));
    let name = format!(
        "{}{}.txt",
        Local::now().format("%Y-%m-%d %H-%M-%S"),
        match kind {
            consult::Kind::Short => "",
            consult::Kind::ShortFull => " full",
            consult::Kind::Bitmaps => " CIDs",
            consult::Kind::Unit(consult::TCM, _) => " TCM",
            consult::Kind::Unit(consult::ABS, _) => " ABS",
            consult::Kind::Unit(..) => " AWD",
        }
    );
    let path = files::app_dir(&ctx.app, CONSULT_DIR)?.join(&name);
    std::fs::write(&path, text).map_err(|e| ui_error("files", e.to_string()))?;
    let (end, why) = match &probe.end {
        consult::End::Complete => ("complete", String::new()),
        consult::End::Stopped => ("stopped", " (stopped)".into()),
        consult::End::EcuSilent(r) => (
            "ecu-silent",
            format!(
                " (the ECU stopped answering after {})",
                r.iter().map(|b| format!("{b:02X}")).collect::<Vec<_>>().join(" ")
            ),
        ),
        consult::End::PortError(e) => ("port", format!(" (port error: {e})")),
    };
    applog::write(&format!(
        "Consult II {what}: {}{why}, {} local ids, {} listed, {} CIDs, ECU restarts after {:04X?}, report {name}; OBD {}",
        if probe.tester.is_some() {
            "answered"
        } else {
            "no answer"
        },
        probe.local_ids().len(),
        probe.listed.len(),
        probe.cids().len(),
        probe.restarts,
        if aborted {
            "not woken again (aborted)"
        } else if back {
            "back"
        } else {
            "not back"
        }
    ));
    if !aborted && !back {
        return Err(ui_error("no-answer", "OBD did not come back after the probe"));
    }
    Ok((
        ProbeInfo {
            file: name,
            answered: probe.tester.is_some(),
            ecu_id: probe.ecu_id(),
            local_ids: probe.local_ids().len(),
            listed: probe.listed.len(),
            cids: probe.cids().len(),
            kind: match kind {
                consult::Kind::Short => "short",
                consult::Kind::ShortFull => "short-full",
                consult::Kind::Bitmaps => "bitmaps",
                consult::Kind::Unit(consult::TCM, false) => "tcm",
                consult::Kind::Unit(consult::ABS, false) => "abs",
                consult::Kind::Unit(_, false) => "awd",
                consult::Kind::Unit(consult::TCM, true) => "tcm-full",
                consult::Kind::Unit(consult::ABS, true) => "abs-full",
                consult::Kind::Unit(_, true) => "awd-full",
            },
            end,
            last_cid: probe.last_cid().map(|x| format!("{x:04X}")),
            restarts: probe.restarts.iter().map(|x| format!("{x:04X}")).collect(),
        },
        aborted,
    ))
}

#[tauri::command]
pub async fn add_mark(state: State<'_, AppState>, text: String) -> CmdResult<u64> {
    ask(state, move |reply| Cmd::Mark(text, reply)).await?
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SampleEvent {
    /// Milliseconds since live data started.
    t: u64,
    values: Vec<(&'static str, f64)>,
    errors: u32,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EndedEvent {
    error: Option<UiError>,
    file: Option<String>,
}

struct Context {
    app: AppHandle,
    info: ConnectInfo,
    layout: O2Layout,
    /// What woke the ECU, to wake it the same way after a lost link.
    protocol: Protocol,
    wake: Wake,
    key_bytes: [u8; 2],
    recording: Arc<Mutex<Option<String>>>,
    probe_stop: Arc<AtomicBool>,
    consult_stop: Arc<AtomicBool>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LinkEvent {
    /// `lost`, `restored` or `gaveUp`.
    state: &'static str,
    seconds: u64,
}

enum Restore {
    Back,
    GaveUp,
    Closed,
}

fn mark_now(live: &mut Option<Live>, text: &str) -> CmdResult<u64> {
    let l = live
        .as_mut()
        .ok_or_else(|| ui_error("not-recording", "not recording"))?;
    let t = l.t();
    let r = l
        .recorder
        .as_mut()
        .ok_or_else(|| ui_error("not-recording", "not recording"))?;
    r.writer
        .mark(t, text.trim())
        .map(|_| t)
        .map_err(|e| ui_error("files", e.to_string()))
}

fn record_event(live: &mut Option<Live>, kind: &str) {
    if let Some(l) = live.as_mut() {
        let t = l.t();
        if let Some(r) = l.recorder.as_mut() {
            let _ = r.writer.event(t, kind);
        }
    }
}

/// The link is gone (cable slipped, ignition switched off and on, interference): wakes the
/// same ECU again for up to a minute. Live data and its recording carry on in the same file, with
/// events where the link went and came back (K-13). Commands keep working meanwhile.
fn restore<L: Link>(
    client: &mut Client<L>,
    rx: &Receiver<Cmd>,
    ctx: &Context,
    live: &mut Option<Live>,
) -> Restore {
    let start = Instant::now();
    let emit = |state, seconds| {
        let _ = ctx.app.emit("link", LinkEvent { state, seconds });
    };
    applog::write("link lost: waking the ECU again");
    emit("lost", 0);
    record_event(live, "link-lost");
    while start.elapsed() < RESTORE_FOR {
        while let Ok(cmd) = rx.try_recv() {
            match cmd {
                Cmd::Close(reply) => {
                    let file = live.take().and_then(Live::finish);
                    log_finished(&file);
                    applog::write("disconnected");
                    let _ = reply.send(file);
                    return Restore::Closed;
                }
                Cmd::StopLive(reply) => {
                    let file = live.take().and_then(Live::finish);
                    log_finished(&file);
                    let _ = reply.send(file);
                }
                Cmd::ReadCodes(reply) => {
                    let _ = reply.send(Err(ui_error("no-answer", "the link is being restored")));
                }
                Cmd::StartLive { reply, .. } => {
                    let _ = reply.send(Err(ui_error("no-answer", "the link is being restored")));
                }
                Cmd::Mark(text, reply) => {
                    let _ = reply.send(mark_now(live, &text));
                }
                Cmd::ClearCodes(reply) => {
                    let _ = reply.send(Err(ui_error("no-answer", "the link is being restored")));
                }
                Cmd::Probe(_, reply) => {
                    let _ = reply.send(Err(ui_error("no-answer", "the link is being restored")));
                }
                Cmd::ConsultCodes(_, reply) => {
                    let _ = reply.send(Err(ui_error("no-answer", "the link is being restored")));
                }
                Cmd::ConsultClear(_, reply) => {
                    let _ = reply.send(Err(ui_error("no-answer", "the link is being restored")));
                }
                Cmd::Tests(reply) => {
                    let _ = reply.send(Err(ui_error("no-answer", "the link is being restored")));
                }
                Cmd::Cvn(reply) => {
                    let _ = reply.send(Err(ui_error("no-answer", "the link is being restored")));
                }
                Cmd::ConsultLive(_, _, _, reply) => {
                    let _ = reply.send(Err(ui_error("no-answer", "the link is being restored")));
                }
            }
        }
        match client.reconnect(ctx.protocol, ctx.wake, ctx.key_bytes, ctx.info.ecu) {
            Ok(_) => {
                let secs = start.elapsed().as_secs();
                applog::write(&format!("link restored after {secs} s"));
                emit("restored", secs);
                record_event(live, "link-restored");
                return Restore::Back;
            }
            // The port itself is gone (USB unplugged): nothing to wake through.
            Err(e @ kline::Error::Io(_)) => {
                applog::write(&format!("link not restored: {e}"));
                break;
            }
            Err(e) => {
                applog::write(&format!("link restore attempt: {e}"));
                std::thread::sleep(Duration::from_millis(500));
            }
        }
    }
    let secs = start.elapsed().as_secs();
    applog::write(&format!("link not restored within {secs} s"));
    emit("gaveUp", secs);
    // Only when live data was running: otherwise there is nothing to stop.
    if let Some(l) = live.take() {
        let file = l.finish();
        log_finished(&file);
        let _ = ctx.app.emit("live-ended", EndedEvent { error: None, file });
    }
    let _ = ctx.app.emit("connection-lost", ());
    Restore::GaveUp
}

struct Recorder {
    writer: Writer<BufWriter<File>>,
    file: String,
}

struct Live {
    /// Polling order: fast PIDs more often than slow ones (L-1).
    schedule: Vec<u8>,
    next: usize,
    start: Instant,
    errors: u32,
    recorder: Option<Recorder>,
}

impl Live {
    fn t(&self) -> u64 {
        u64::try_from(self.start.elapsed().as_millis()).unwrap_or(u64::MAX)
    }

    fn finish(self) -> Option<String> {
        let t = self.t();
        self.recorder.map(|r| {
            let _ = r.writer.end(t);
            r.file
        })
    }
}

fn open_recorder(ctx: &Context, pids: &[u8]) -> CmdResult<Recorder> {
    let dir = files::app_dir(&ctx.app, RECORDINGS_DIR)?;
    let now = Local::now();
    let file = format!("{}.{}", now.format("%Y-%m-%d %H-%M-%S"), recording::EXTENSION);
    let out = File::create(dir.join(&file)).map_err(|e| ui_error("files", e.to_string()))?;
    let header = Header {
        format: recording::FORMAT.into(),
        app: APP_VERSION.into(),
        started_at: now.to_rfc3339_opts(chrono::SecondsFormat::Secs, false),
        source: ctx.info.source.clone(),
        simulated: ctx.info.simulated,
        protocol: ctx.info.protocol.into(),
        ecu: ctx.info.ecu,
        vin: ctx.info.vin.clone(),
        o2_layout: ctx.info.o2_layout.into(),
        pids: pids.to_vec(),
    };
    let writer = Writer::new(BufWriter::new(out), header).map_err(|e| ui_error("files", e.to_string()))?;
    Ok(Recorder { writer, file })
}

/// The worker: answers commands, polls live data, keeps the session alive.
/// After a Consult abort (a silence or a bad answer, maybe an ECU restart): the worker ends, the port
/// closes, nothing more is sent. The interface goes back to the connect screen.
fn end_after_abort(ctx: &Context) {
    applog::write(
        "Consult II aborted: connection closed, nothing more sent; connect again after checking the car",
    );
    let _ = ctx.app.emit("connection-lost", ());
}

fn run<L: Link>(mut client: Client<L>, rx: Receiver<Cmd>, ctx: Context) {
    let mut live: Option<Live> = None;
    let mut quiet_since = Instant::now();
    let mut keep_alive_misses = 0;
    loop {
        if let Ok(mut r) = ctx.recording.lock() {
            *r = live
                .as_ref()
                .and_then(|l| l.recorder.as_ref().map(|r| r.file.clone()));
        }
        let cmd = if live.is_some() {
            match rx.try_recv() {
                Ok(c) => Some(c),
                Err(mpsc::TryRecvError::Empty) => None,
                Err(mpsc::TryRecvError::Disconnected) => break,
            }
        } else {
            match rx.recv_timeout(KEEP_ALIVE.saturating_sub(quiet_since.elapsed())) {
                Ok(c) => Some(c),
                Err(RecvTimeoutError::Timeout) => None,
                Err(RecvTimeoutError::Disconnected) => break,
            }
        };
        match cmd {
            Some(Cmd::Close(reply)) => {
                let file = live.take().and_then(Live::finish);
                log_finished(&file);
                applog::write("disconnected");
                let _ = reply.send(file);
                break;
            }
            Some(Cmd::ReadCodes(reply)) => {
                let result = read_all_codes(&mut client, ctx.layout);
                match &result {
                    Ok(c) => applog::write(&format!(
                        "codes: {}",
                        c.ecus
                            .iter()
                            .map(|e| format!(
                                "ECU {}: stored [{}], pending [{}]",
                                e.address.map_or("?".into(), |a| format!("{a:02X}")),
                                e.stored.join(" "),
                                e.pending.join(" ")
                            ))
                            .collect::<Vec<_>>()
                            .join("; ")
                    )),
                    Err(e) => applog::write(&format!("codes failed: {}", e.message)),
                }
                if let (Ok(codes), Some(l)) = (&result, live.as_mut()) {
                    let t = l.t();
                    if let Some(r) = l.recorder.as_mut() {
                        let main = codes.ecus.iter().find(|e| e.address == ctx.info.ecu);
                        let _ = r.writer.codes(
                            t,
                            main.map(|e| e.stored.clone()).unwrap_or_default(),
                            main.map(|e| e.pending.clone()).unwrap_or_default(),
                        );
                    }
                }
                quiet_since = Instant::now();
                let _ = reply.send(result);
            }
            Some(Cmd::StartLive { pids, record, reply }) => {
                if let Some(l) = live.take() {
                    l.finish();
                }
                let recorder = if record {
                    match open_recorder(&ctx, &pids) {
                        Ok(r) => Some(r),
                        Err(e) => {
                            applog::write(&format!("recording failed: {}", e.message));
                            let _ = reply.send(Err(e));
                            continue;
                        }
                    }
                } else {
                    None
                };
                let file = recorder.as_ref().map(|r| r.file.clone());
                applog::write(&format!(
                    "live data: {} PIDs{}",
                    pids.len(),
                    file.as_deref()
                        .map(|f| format!(", recording {f}"))
                        .unwrap_or_default()
                ));
                live = Some(Live {
                    schedule: live_schedule(&pids),
                    next: 0,
                    start: Instant::now(),
                    errors: 0,
                    recorder,
                });
                let _ = reply.send(Ok(file));
            }
            Some(Cmd::StopLive(reply)) => {
                let file = live.take().and_then(Live::finish);
                log_finished(&file);
                let _ = reply.send(file);
                quiet_since = Instant::now();
            }
            Some(Cmd::ClearCodes(reply)) => {
                let r = if live.is_some() {
                    Err(ui_error("busy", "live data is running"))
                } else {
                    clear_and_reread(&mut client, &ctx)
                };
                quiet_since = Instant::now();
                let _ = reply.send(r);
            }
            Some(Cmd::ConsultClear(ecu, reply)) => {
                let (r, aborted) = if live.is_some() {
                    (Err(ui_error("busy", "live data is running")), false)
                } else {
                    run_clear(&mut client, &ctx, ecu)
                };
                quiet_since = Instant::now();
                keep_alive_misses = 0;
                let _ = reply.send(r);
                if aborted {
                    end_after_abort(&ctx);
                    break;
                }
            }
            Some(Cmd::ConsultCodes(ecu, reply)) => {
                let (r, aborted) = if live.is_some() {
                    (Err(ui_error("busy", "live data is running")), false)
                } else {
                    run_codes(&mut client, &ctx, ecu)
                };
                quiet_since = Instant::now();
                keep_alive_misses = 0;
                let _ = reply.send(r);
                if aborted {
                    end_after_abort(&ctx);
                    break;
                }
            }
            Some(Cmd::Probe(kind, reply)) => {
                let (r, aborted) = if live.is_some() {
                    (Err(ui_error("busy", "live data is running")), false)
                } else {
                    run_probe(&mut client, &ctx, kind)
                };
                quiet_since = Instant::now();
                keep_alive_misses = 0;
                let _ = reply.send(r);
                if aborted {
                    end_after_abort(&ctx);
                    break;
                }
            }
            Some(Cmd::ConsultLive(ecu, cids, record, reply)) => {
                if live.is_some() {
                    let _ = reply.send(Err(ui_error("busy", "live data is running")));
                } else {
                    let aborted = run_consult_live(&mut client, &ctx, ecu, cids, record, reply);
                    if aborted {
                        end_after_abort(&ctx);
                        break;
                    }
                }
                quiet_since = Instant::now();
                keep_alive_misses = 0;
            }
            Some(Cmd::Cvn(reply)) => {
                let r = if live.is_some() {
                    Err(ui_error("busy", "live data is running"))
                } else {
                    read_cvn_patiently(&mut client, &ctx)
                };
                quiet_since = Instant::now();
                let _ = reply.send(r);
            }
            Some(Cmd::Tests(reply)) => {
                let r = if live.is_some() {
                    Err(ui_error("busy", "live data is running"))
                } else {
                    read_test_results(&mut client, &ctx)
                };
                quiet_since = Instant::now();
                let _ = reply.send(r);
            }
            Some(Cmd::Mark(text, reply)) => {
                let _ = reply.send(mark_now(&mut live, &text));
            }
            None => {}
        }

        if let Some(l) = live.as_mut() {
            if l.schedule.is_empty() {
                std::thread::sleep(Duration::from_millis(100));
                continue;
            }
            let pid = l.schedule[l.next % l.schedule.len()];
            l.next = l.next.wrapping_add(1);
            match client.current(pid) {
                // No answer at all: the session may be gone (the ECU closes it after 5 s).
                Ok(answers) if answers.is_empty() => {
                    l.errors += 1;
                    if l.errors >= MAX_ERRORS {
                        l.errors = 0;
                        match restore(&mut client, &rx, &ctx, &mut live) {
                            Restore::Back => {}
                            Restore::GaveUp | Restore::Closed => break,
                        }
                    }
                }
                Ok(answers) => {
                    l.errors = 0;
                    let t = l.t();
                    // Only the ECU being read: another ECU's value is not this one's (no stand-in).
                    let data = answers
                        .iter()
                        .find(|a| a.ecu == ctx.info.ecu)
                        .map(|a| a.data.clone());
                    if let Some(data) = data {
                        if let Some(r) = l.recorder.as_mut() {
                            if let Err(e) = r.writer.pid(t, pid, &data) {
                                applog::write(&format!("recording stopped, write failed: {e}"));
                                let _ = ctx
                                    .app
                                    .emit("recording-failed", ui_error("files", format!("{}: {e}", r.file)));
                                l.recorder = None;
                            }
                        }
                        let values = params_of(pid, ctx.layout)
                            .into_iter()
                            .filter_map(|p| p.decode(&data).map(|v| (p.id, v)))
                            .collect();
                        let _ = ctx.app.emit("sample", SampleEvent { t, values, errors: 0 });
                    }
                }
                Err(e) => {
                    l.errors += 1;
                    applog::write(&format!("live data: PID {pid:02X}: {e}"));
                    if l.errors >= MAX_ERRORS {
                        l.errors = 0;
                        match restore(&mut client, &rx, &ctx, &mut live) {
                            Restore::Back => {}
                            Restore::GaveUp | Restore::Closed => break,
                        }
                    }
                }
            }
            quiet_since = Instant::now();
        } else if quiet_since.elapsed() >= KEEP_ALIVE {
            // Keep-alive: the cheapest allowed request (supported PIDs).
            match client.current(0x00) {
                Ok(a) if !a.is_empty() => keep_alive_misses = 0,
                _ => keep_alive_misses += 1,
            }
            quiet_since = Instant::now();
            if keep_alive_misses >= 2 {
                keep_alive_misses = 0;
                applog::write("no answer to keep-alive");
                match restore(&mut client, &rx, &ctx, &mut live) {
                    Restore::Back => {}
                    Restore::GaveUp | Restore::Closed => break,
                }
            }
        }
    }
    if let Ok(mut r) = ctx.recording.lock() {
        *r = None;
    }
}

fn log_finished(file: &Option<String>) {
    match file {
        Some(f) => applog::write(&format!("live data stopped, recording saved: {f}")),
        None => applog::write("live data stopped"),
    }
}
