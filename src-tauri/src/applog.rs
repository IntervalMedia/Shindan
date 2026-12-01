//! `Documents\Shindan\Program log.txt`: errors, connections, recordings, codes read
//! and crashes, with times. It stays on the computer; the user can pack it for the developer.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

use chrono::Local;

pub const FILE: &str = "Program log.txt";
const OLD: &str = "Program log (previous).txt";
/// Past this size the log starts over; the previous one is kept once.
const MAX_BYTES: u64 = 2 * 1024 * 1024;

static PATH: OnceLock<PathBuf> = OnceLock::new();
static WRITE: Mutex<()> = Mutex::new(());

/// Remembers where the log goes and installs the crash hook.
pub fn init(dir: PathBuf) {
    let _ = PATH.set(dir.join(FILE));
    let default = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let place = info
            .location()
            .map(|l| format!("{}:{}", l.file(), l.line()))
            .unwrap_or_default();
        let what = info
            .payload()
            .downcast_ref::<&str>()
            .map(|s| s.to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned())
            .unwrap_or_default();
        let thread = std::thread::current().name().unwrap_or("?").to_string();
        write(&format!("CRASH in thread {thread} at {place}: {what}"));
        default(info);
    }));
    write(&format!(
        "start: Shindan {} ({} {})",
        env!("CARGO_PKG_VERSION"),
        std::env::consts::OS,
        std::env::consts::ARCH
    ));
}

/// Appends one line; never fails (a log must not break the program).
pub fn write(line: &str) {
    let Some(path) = PATH.get() else { return };
    let Ok(_guard) = WRITE.lock() else { return };
    if fs::metadata(path).map(|m| m.len() > MAX_BYTES).unwrap_or(false) {
        let _ = fs::rename(path, path.with_file_name(OLD));
    }
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(f, "{}  {line}", Local::now().format("%Y-%m-%d %H:%M:%S"));
    }
}

/// For the UI: script errors and anything the interface wants on record.
#[tauri::command]
pub fn app_log(line: String) {
    let line: String = line.chars().take(2000).collect();
    write(&format!("ui: {line}"));
}
