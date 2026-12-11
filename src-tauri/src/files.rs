//! Where the app keeps its files, and the commands for recordings on disk.

use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use obd::recording::{self, Line, Loaded, EXTENSION};
use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

use crate::applog;
use crate::session::{recording_now, ui_error, AppState, CmdResult};

pub const RECORDINGS_DIR: &str = "Recordings";
pub const LOGS_DIR: &str = "Exchange logs";
pub const BUNDLES_DIR: &str = "Bug reports";
/// Reports of the Consult II probe.
pub const CONSULT_DIR: &str = "Consult II";
/// Reports of the on-board test results (mode 06).
pub const TESTS_DIR: &str = "Tests";
/// Workshop reports (HTML, to read or print to PDF).
pub const REPORTS_DIR: &str = "Reports";
/// Recordings exported as CSV.
pub const EXPORTS_DIR: &str = "Exports";

/// `Documents\Shindan\<sub>`, created if missing.
pub fn app_dir(app: &AppHandle, sub: &str) -> CmdResult<PathBuf> {
    let docs = app
        .path()
        .document_dir()
        .map_err(|e| ui_error("files", e.to_string()))?;
    let base = docs.join("Shindan");
    let dir = if sub.is_empty() { base } else { base.join(sub) };
    // Only the part under Documents goes into the message: the full path holds the user name.
    let shown = if sub.is_empty() {
        "Shindan".to_string()
    } else {
        Path::new("Shindan").join(sub).display().to_string()
    };
    fs::create_dir_all(&dir).map_err(|e| ui_error("files", format!("{shown}: {e}")))?;
    Ok(dir)
}

/// A file inside the recordings folder; refuses anything that would leave it.
fn recording_path(app: &AppHandle, file: &str) -> CmdResult<PathBuf> {
    let name = Path::new(file);
    let plain = name.components().count() == 1 && name.extension().is_some_and(|e| e == EXTENSION);
    if !plain {
        return Err(ui_error("files", format!("not a recording: {file}")));
    }
    Ok(app_dir(app, RECORDINGS_DIR)?.join(name))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingInfo {
    file: String,
    started_at: String,
    duration_ms: u64,
    simulated: bool,
    vin: Option<String>,
    size_bytes: u64,
    cut_off: bool,
}

/// Header and last lines only, so long recordings list quickly.
fn summarize(path: &Path) -> Option<RecordingInfo> {
    let mut f = fs::File::open(path).ok()?;
    let size = f.metadata().ok()?.len();
    let mut head = String::new();
    (&mut f).take(1 << 16).read_to_string(&mut head).ok()?;
    let header = match serde_json::from_str::<Line>(head.lines().next()?) {
        Ok(Line::Header(h)) if h.format == recording::FORMAT => h,
        _ => return None,
    };
    let tail_len = size.min(4096);
    f.seek(SeekFrom::End(-(tail_len as i64))).ok()?;
    let mut tail = String::new();
    f.read_to_string(&mut tail).ok()?;
    let mut duration = 0;
    let mut cut_off = true;
    for line in tail.lines().rev() {
        match serde_json::from_str::<Line>(line) {
            Ok(Line::End { t }) => {
                duration = t;
                cut_off = false;
                break;
            }
            Ok(
                Line::Pid { t, .. } | Line::Mark { t, .. } | Line::Codes { t, .. } | Line::Event { t, .. },
            ) => {
                duration = t;
                break;
            }
            _ => {}
        }
    }
    Some(RecordingInfo {
        file: path.file_name()?.to_string_lossy().into_owned(),
        started_at: header.started_at,
        duration_ms: duration,
        simulated: header.simulated,
        vin: header.vin,
        size_bytes: size,
        cut_off,
    })
}

#[tauri::command]
pub async fn list_recordings(app: AppHandle) -> CmdResult<Vec<RecordingInfo>> {
    let dir = app_dir(&app, RECORDINGS_DIR)?;
    let mut out: Vec<RecordingInfo> = fs::read_dir(&dir)
        .map_err(|e| ui_error("files", e.to_string()))?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e == EXTENSION))
        .filter_map(|p| summarize(&p))
        .collect();
    out.sort_by(|a, b| b.file.cmp(&a.file));
    Ok(out)
}

#[tauri::command]
pub async fn load_recording(app: AppHandle, file: String) -> CmdResult<Loaded> {
    let path = recording_path(&app, &file)?;
    let text = fs::read_to_string(&path).map_err(|e| ui_error("files", e.to_string()))?;
    recording::load(&text).map_err(|e| ui_error("files", e))
}

pub const DELETED_DIR: &str = "Deleted";

/// A free name in `Recordings\Deleted\` for `name` (adds " (2)", " (3)"… if taken).
fn deleted_target(app: &AppHandle, name: &str) -> CmdResult<PathBuf> {
    let dir = app_dir(app, RECORDINGS_DIR)?.join(DELETED_DIR);
    fs::create_dir_all(&dir).map_err(|e| ui_error("files", e.to_string()))?;
    let stem = name.strip_suffix(&format!(".{EXTENSION}")).unwrap_or(name);
    let mut path = dir.join(name);
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("{stem} ({n}).{EXTENSION}"));
        n += 1;
    }
    Ok(path)
}

fn not_recording_now(state: &AppState, file: &str) -> CmdResult<()> {
    if recording_now(state).as_deref() == Some(file) {
        return Err(ui_error("busy", format!("{file} is being recorded")));
    }
    Ok(())
}

/// Moves a recording to `Recordings\Deleted\`: out of the list, but not gone. The user can move
/// it back in Explorer.
#[tauri::command]
pub async fn delete_recording(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    file: String,
) -> CmdResult<()> {
    not_recording_now(&state, &file)?;
    let from = recording_path(&app, &file)?;
    let to = deleted_target(&app, &file)?;
    fs::rename(&from, &to).map_err(|e| ui_error("files", e.to_string()))?;
    applog::write(&format!("recording moved to {DELETED_DIR}: {file}"));
    Ok(())
}

/// Keeps only `from_ms..=to_ms` of a recording. The full original goes to `Recordings\Deleted\`
/// first, so a wrong cut loses nothing.
#[tauri::command]
pub async fn trim_recording(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    file: String,
    from_ms: u64,
    to_ms: u64,
) -> CmdResult<()> {
    not_recording_now(&state, &file)?;
    let path = recording_path(&app, &file)?;
    let text = fs::read_to_string(&path).map_err(|e| ui_error("files", e.to_string()))?;
    let started = recording::load(&text)
        .map_err(|e| ui_error("files", e))?
        .header
        .started_at;
    let new_start = chrono::DateTime::parse_from_rfc3339(&started)
        .map(|t| {
            (t + chrono::Duration::milliseconds(i64::try_from(from_ms).unwrap_or(0)))
                .to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
        })
        .unwrap_or(started);
    let cut = recording::trim(&text, from_ms, to_ms, &new_start).map_err(|e| ui_error("files", e))?;
    let stem = file.strip_suffix(&format!(".{EXTENSION}")).unwrap_or(&file);
    let backup = deleted_target(&app, &format!("{stem} (before trim).{EXTENSION}"))?;
    fs::copy(&path, &backup).map_err(|e| ui_error("files", e.to_string()))?;
    fs::write(&path, cut).map_err(|e| ui_error("files", e.to_string()))?;
    applog::write(&format!("recording trimmed to {from_ms}..{to_ms} ms: {file}"));
    Ok(())
}

#[tauri::command]
pub async fn open_folder(app: AppHandle, which: String) -> CmdResult<()> {
    let sub = match which.as_str() {
        "logs" => LOGS_DIR,
        "bundles" => BUNDLES_DIR,
        "consult" => CONSULT_DIR,
        "tests" => TESTS_DIR,
        "reports" => REPORTS_DIR,
        "exports" => EXPORTS_DIR,
        "" => "",
        _ => RECORDINGS_DIR,
    };
    let dir = app_dir(&app, sub)?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(|e| ui_error("files", e.to_string()))
}

/// Writes a file the interface made — a report (`.html`) into `Reports`, or a CSV export into
/// `Exports` — and opens it if asked. Only those two folders and extensions; the name is the
/// interface's own (a date and the kind), checked again here.
#[tauri::command]
pub async fn save_file(
    app: AppHandle,
    kind: String,
    name: String,
    content: String,
    open: bool,
) -> CmdResult<String> {
    let (sub, ext) = match kind.as_str() {
        "report" => (REPORTS_DIR, ".html"),
        "csv" => (EXPORTS_DIR, ".csv"),
        // A stall event of Consult live data (docs/consult-tools.md).
        "stall" => (CONSULT_DIR, ".csv"),
        _ => return Err(ui_error("files", format!("unknown kind {kind}"))),
    };
    let ok = name.ends_with(ext)
        && !name.starts_with('.')
        && name.chars().all(|c| c.is_alphanumeric() || " -_.".contains(c));
    if !ok {
        return Err(ui_error("files", format!("bad file name {name}")));
    }
    let path = app_dir(&app, sub)?.join(&name);
    fs::write(&path, content).map_err(|e| ui_error("files", e.to_string()))?;
    applog::write(&format!("saved {sub}\\{name}"));
    if open {
        app.opener()
            .open_path(path.to_string_lossy(), None::<&str>)
            .map_err(|e| ui_error("files", e.to_string()))?;
    }
    Ok(name)
}

/// Packs what the app keeps (recordings, reports, exchange logs, the program log) plus `info.txt`
/// into one zip in `Bug reports\`, for the user to attach to an issue. Nothing leaves the computer
/// by itself. No paths go in (they may hold the Windows user name), nor deleted recordings or
/// earlier bundles; the recordings and reports do hold the VIN, which the UI says.
#[tauri::command]
pub async fn export_bundle(app: AppHandle) -> CmdResult<String> {
    use std::io::Write as _;
    use zip::write::SimpleFileOptions;

    let err = |e: &dyn std::fmt::Display| ui_error("files", e.to_string());
    let base = app_dir(&app, "")?;
    let name = format!(
        "Shindan {} {}.zip",
        env!("CARGO_PKG_VERSION"),
        chrono::Local::now().format("%Y-%m-%d %H-%M")
    );
    let path = app_dir(&app, BUNDLES_DIR)?.join(&name);
    let mut zip = zip::ZipWriter::new(fs::File::create(&path).map_err(|e| err(&e))?);
    let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

    zip.start_file("info.txt", opts).map_err(|e| err(&e))?;
    let info = format!(
        "Shindan {}\r\nOS: {} {}\r\nPacked: {}\r\n",
        env!("CARGO_PKG_VERSION"),
        std::env::consts::OS,
        std::env::consts::ARCH,
        chrono::Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false),
    );
    zip.write_all(info.as_bytes()).map_err(|e| err(&e))?;

    let mut files = Vec::new();
    collect(&base, &base, &mut files);
    let count = files.len();
    for (file, inside) in files {
        let Ok(bytes) = fs::read(&file) else { continue };
        zip.start_file(inside, opts).map_err(|e| err(&e))?;
        zip.write_all(&bytes).map_err(|e| err(&e))?;
    }
    zip.finish().map_err(|e| err(&e))?;
    crate::applog::write(&format!("developer bundle: {name} ({count} files)"));
    Ok(name)
}

/// The bundle folder of versions before 0.15.1.
const OLD_BUNDLES_DIR: &str = "For the developer";

/// Every file under `dir`, with its path inside the zip; earlier bundles and deleted recordings are
/// left out.
fn collect(root: &Path, dir: &Path, out: &mut Vec<(PathBuf, String)>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    let skip = [
        root.join(BUNDLES_DIR),
        root.join(OLD_BUNDLES_DIR),
        root.join(RECORDINGS_DIR).join(DELETED_DIR),
    ];
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if !skip.contains(&path) {
                collect(root, &path, out);
            }
        } else if let Ok(rel) = path.strip_prefix(root) {
            let inside = rel
                .components()
                .map(|c| c.as_os_str().to_string_lossy())
                .collect::<Vec<_>>()
                .join("/");
            out.push((path, inside));
        }
    }
}
