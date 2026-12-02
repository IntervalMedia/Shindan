//! Recording file: JSON lines. The first line is the header; then raw answers as they arrived, so
//! a better conversion later also applies to old recordings. Format: `docs/recording-format.md`.

use std::collections::BTreeMap;
use std::io::{self, Write};

use serde::{Deserialize, Serialize};

use crate::pids::{params_of, O2Layout};

pub const FORMAT: &str = "shindan-recording-1";
pub const EXTENSION: &str = "shrec";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Header {
    pub format: String,
    pub app: String,
    pub started_at: String,
    /// Port name, or `simulator`.
    pub source: String,
    pub simulated: bool,
    pub protocol: String,
    /// The ECU whose answers are recorded (the engine ECU).
    pub ecu: Option<u8>,
    pub vin: Option<String>,
    /// `two` (PID 13) or `four` (PID 1D): names of the O2 sensors.
    pub o2_layout: String,
    /// The PIDs polled, in order.
    pub pids: Vec<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Line {
    Header(Header),
    /// Mode 01 answer: data bytes after `41 pid`, hex. `t`: milliseconds since the start.
    Pid {
        t: u64,
        pid: u8,
        data: String,
    },
    /// Codes read during the recording.
    Codes {
        t: u64,
        stored: Vec<String>,
        pending: Vec<String>,
    },
    /// Something the program noticed: `link-lost`, `link-restored`. Shown translated.
    Event {
        t: u64,
        kind: String,
    },
    Mark {
        t: u64,
        text: String,
    },
    End {
        t: u64,
    },
}

pub fn layout_id(l: O2Layout) -> &'static str {
    match l {
        O2Layout::TwoBanks => "two",
        O2Layout::FourBanks => "four",
    }
}

pub fn layout_of(id: &str) -> O2Layout {
    if id == "four" {
        O2Layout::FourBanks
    } else {
        O2Layout::TwoBanks
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02X}")).collect()
}

fn unhex(s: &str) -> Option<Vec<u8>> {
    if !s.len().is_multiple_of(2) {
        return None;
    }
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok())
        .collect()
}

pub struct Writer<W: Write> {
    out: W,
}

impl<W: Write> Writer<W> {
    pub fn new(mut out: W, header: Header) -> io::Result<Self> {
        line(&mut out, &Line::Header(header))?;
        Ok(Writer { out })
    }

    pub fn pid(&mut self, t: u64, pid: u8, data: &[u8]) -> io::Result<()> {
        line(
            &mut self.out,
            &Line::Pid {
                t,
                pid,
                data: hex(data),
            },
        )
    }

    pub fn codes(&mut self, t: u64, stored: Vec<String>, pending: Vec<String>) -> io::Result<()> {
        line(&mut self.out, &Line::Codes { t, stored, pending })
    }

    pub fn event(&mut self, t: u64, kind: &str) -> io::Result<()> {
        line(&mut self.out, &Line::Event { t, kind: kind.into() })
    }

    pub fn mark(&mut self, t: u64, text: &str) -> io::Result<()> {
        line(&mut self.out, &Line::Mark { t, text: text.into() })
    }

    pub fn end(mut self, t: u64) -> io::Result<()> {
        line(&mut self.out, &Line::End { t })?;
        self.out.flush()
    }
}

fn line<W: Write>(out: &mut W, l: &Line) -> io::Result<()> {
    let text = serde_json::to_string(l).map_err(io::Error::other)?;
    writeln!(out, "{text}")?;
    // A recording cut off by a crash or an unplugged laptop keeps everything up to here.
    out.flush()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Series {
    pub id: String,
    pub unit: String,
    pub t: Vec<u64>,
    pub v: Vec<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Loaded {
    pub header: Header,
    pub series: Vec<Series>,
    pub marks: Vec<(u64, String)>,
    pub events: Vec<(u64, String)>,
    pub codes: Vec<(u64, Vec<String>, Vec<String>)>,
    pub duration_ms: u64,
    /// No end line: the program stopped before finishing the file.
    pub cut_off: bool,
    pub skipped_lines: usize,
}

/// Reads a recording; unreadable lines are counted and skipped.
pub fn load(text: &str) -> Result<Loaded, String> {
    let mut lines = text.lines();
    let header = match lines.next().map(serde_json::from_str::<Line>) {
        Some(Ok(Line::Header(h))) if h.format == FORMAT => h,
        _ => return Err("not a Shindan recording".into()),
    };
    let layout = layout_of(&header.o2_layout);
    let mut series: BTreeMap<String, Series> = BTreeMap::new();
    let mut order: Vec<String> = Vec::new();
    let mut out = Loaded {
        header: header.clone(),
        series: Vec::new(),
        marks: Vec::new(),
        events: Vec::new(),
        codes: Vec::new(),
        duration_ms: 0,
        cut_off: true,
        skipped_lines: 0,
    };
    for l in lines {
        if l.trim().is_empty() {
            continue;
        }
        match serde_json::from_str::<Line>(l) {
            Ok(Line::Pid { t, pid, data }) => {
                let Some(bytes) = unhex(&data) else {
                    out.skipped_lines += 1;
                    continue;
                };
                for p in params_of(pid, layout) {
                    if let Some(v) = p.decode(&bytes) {
                        let s = series.entry(p.id.to_string()).or_insert_with(|| {
                            order.push(p.id.to_string());
                            Series {
                                id: p.id.to_string(),
                                unit: p.unit.to_string(),
                                t: Vec::new(),
                                v: Vec::new(),
                            }
                        });
                        s.t.push(t);
                        s.v.push(v);
                    }
                }
                out.duration_ms = out.duration_ms.max(t);
            }
            Ok(Line::Codes { t, stored, pending }) => {
                out.codes.push((t, stored, pending));
                out.duration_ms = out.duration_ms.max(t);
            }
            Ok(Line::Event { t, kind }) => {
                out.events.push((t, kind));
                out.duration_ms = out.duration_ms.max(t);
            }
            Ok(Line::Mark { t, text }) => {
                out.marks.push((t, text));
                out.duration_ms = out.duration_ms.max(t);
            }
            Ok(Line::End { t }) => {
                out.cut_off = false;
                out.duration_ms = out.duration_ms.max(t);
            }
            Ok(Line::Header(_)) | Err(_) => out.skipped_lines += 1,
        }
    }
    out.series = order.into_iter().filter_map(|id| series.remove(&id)).collect();
    Ok(out)
}

/// Keeps `from_ms..=to_ms` of a recording, with times counted from the new start. The header is
/// kept, with `started_at` replaced by the caller (the new start time).
pub fn trim(text: &str, from_ms: u64, to_ms: u64, started_at: &str) -> Result<String, String> {
    if to_ms <= from_ms {
        return Err("empty part".into());
    }
    let mut lines = text.lines();
    let mut header = match lines.next().map(serde_json::from_str::<Line>) {
        Some(Ok(Line::Header(h))) if h.format == FORMAT => h,
        _ => return Err("not a Shindan recording".into()),
    };
    header.started_at = started_at.into();
    let shift = |t: u64| t - from_ms;
    let inside = |t: u64| (from_ms..=to_ms).contains(&t);
    let mut out = Vec::new();
    line(&mut out, &Line::Header(header)).map_err(|e| e.to_string())?;
    for l in lines {
        let kept = match serde_json::from_str::<Line>(l) {
            Ok(Line::Pid { t, pid, data }) if inside(t) => Line::Pid {
                t: shift(t),
                pid,
                data,
            },
            Ok(Line::Codes { t, stored, pending }) if inside(t) => Line::Codes {
                t: shift(t),
                stored,
                pending,
            },
            Ok(Line::Event { t, kind }) if inside(t) => Line::Event { t: shift(t), kind },
            Ok(Line::Mark { t, text }) if inside(t) => Line::Mark { t: shift(t), text },
            _ => continue,
        };
        line(&mut out, &kept).map_err(|e| e.to_string())?;
    }
    line(&mut out, &Line::End { t: to_ms - from_ms }).map_err(|e| e.to_string())?;
    String::from_utf8(out).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn header() -> Header {
        Header {
            format: FORMAT.into(),
            app: "0.1.0".into(),
            started_at: "2026-12-01T12:00:00+07:00".into(),
            source: "simulator".into(),
            simulated: true,
            protocol: "iso14230-fast".into(),
            ecu: Some(0x10),
            vin: None,
            o2_layout: "two".into(),
            pids: vec![0x0C, 0x14],
        }
    }

    #[test]
    fn writes_and_reads_back() {
        let mut buf = Vec::new();
        {
            let mut w = Writer::new(&mut buf, header()).expect("header");
            w.pid(100, 0x0C, &[0x0B, 0xB8]).expect("pid");
            w.pid(200, 0x14, &[0x5A, 0x80]).expect("pid");
            w.codes(300, vec!["P0455".into()], vec![]).expect("codes");
            w.mark(350, "2500 rpm").expect("mark");
            w.end(400).expect("end");
        }
        let text = String::from_utf8(buf).expect("utf8");
        let r = load(&text).expect("load");
        assert!(!r.cut_off);
        assert_eq!(r.duration_ms, 400);
        let ids: Vec<&str> = r.series.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, ["rpm", "o2_b1s1", "o2trim_b1s1"]);
        assert_eq!(r.series[0].v, vec![750.0]);
        assert_eq!(r.codes[0].1, vec!["P0455".to_string()]);
        assert_eq!(r.marks, vec![(350, "2500 rpm".to_string())]);
    }

    #[test]
    fn cut_off_recording_still_loads() {
        let mut buf = Vec::new();
        {
            let mut w = Writer::new(&mut buf, header()).expect("header");
            w.pid(100, 0x0C, &[0x0B, 0xB8]).expect("pid");
        }
        let mut text = String::from_utf8(buf).expect("utf8");
        text.push_str("{\"type\":\"pid\",\"t\":2");
        let r = load(&text).expect("load");
        assert!(r.cut_off);
        assert_eq!(r.skipped_lines, 1);
        assert_eq!(r.series[0].t, vec![100]);
    }

    #[test]
    fn trim_keeps_the_part_and_moves_the_clock() {
        let mut buf = Vec::new();
        {
            let mut w = Writer::new(&mut buf, header()).expect("header");
            w.pid(100, 0x0C, &[0x0B, 0xB8]).expect("pid");
            w.pid(1_100, 0x0C, &[0x0C, 0x80]).expect("pid");
            w.event(1_500, "link-lost").expect("event");
            w.mark(2_000, "2500 rpm").expect("mark");
            w.pid(3_100, 0x0C, &[0x0D, 0x00]).expect("pid");
            w.end(4_000).expect("end");
        }
        let text = String::from_utf8(buf).expect("utf8");
        let cut = trim(&text, 1_000, 2_500, "2026-12-01T12:00:01+07:00").expect("trim");
        let r = load(&cut).expect("load");
        assert_eq!(r.header.started_at, "2026-12-01T12:00:01+07:00");
        assert_eq!(r.series[0].t, vec![100]);
        assert_eq!(r.series[0].v, vec![800.0]);
        assert_eq!(r.events, vec![(500, "link-lost".to_string())]);
        assert_eq!(r.marks, vec![(1_000, "2500 rpm".to_string())]);
        assert_eq!(r.duration_ms, 1_500);
        assert!(!r.cut_off);
        assert!(trim(&text, 2_000, 2_000, "x").is_err());
    }

    #[test]
    fn other_files_are_refused() {
        assert!(load("{\"hello\":1}").is_err());
        assert!(load("").is_err());
    }
}
