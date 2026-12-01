//! Where the app keeps its files, and the commands for recordings on disk.

use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use obd::recording::{self, Line, Loaded, EXTENSION};
use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

use crate::session::{ui_error, CmdResult};

pub const RECORDINGS_DIR: &str = "Recordings";
pub const LOGS_DIR: &str = "Exchange logs";
pub const BUNDLES_DIR: &str = "For the developer";

/// `Documents\Shindan\<sub>`, created if missing.
pub fn app_dir(app: &AppHandle, sub: &str) -> CmdResult<PathBuf> {
    let docs = app
        .path()
        .document_dir()
        .map_err(|e| ui_error("files", e.to_string()))?;
    let base = docs.join("Shindan");
    let dir = if sub.is_empty() { base } else { base.join(sub) };
    fs::create_dir_all(&dir).map_err(|e| ui_error("files", format!("{}: {e}", dir.display())))?;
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
            Ok(Line::Pid { t, .. } | Line::Mark { t, .. } | Line::Codes { t, .. }) => {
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

#[tauri::command]
pub async fn open_folder(app: AppHandle, which: String) -> CmdResult<()> {
    let sub = match which.as_str() {
        "logs" => LOGS_DIR,
        "bundles" => BUNDLES_DIR,
        "" => "",
        _ => RECORDINGS_DIR,
    };
    let dir = app_dir(&app, sub)?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(|e| ui_error("files", e.to_string()))
}

/// Packs everything the app keeps (recordings, exchange logs, the program log) plus `info.txt` into
/// one zip in `For the developer\`, for the user to send. Nothing leaves the computer by itself.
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
        "Shindan {}\r\nOS: {} {}\r\nPacked: {}\r\nFolder: {}\r\n",
        env!("CARGO_PKG_VERSION"),
        std::env::consts::OS,
        std::env::consts::ARCH,
        chrono::Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false),
        base.display()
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

/// Every file under `dir`, with its path inside the zip; earlier bundles are left out.
fn collect(root: &Path, dir: &Path, out: &mut Vec<(PathBuf, String)>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if path != root.join(BUNDLES_DIR) {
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
