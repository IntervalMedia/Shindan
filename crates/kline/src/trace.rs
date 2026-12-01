//! Exchange log: every byte to and from the K-line with a timestamp, plus line events (break,
//! baud rate), for debugging link problems.
//!
//! ```text
//! +0.300 break on
//! +0.325 break off
//! +0.350 → C1 33 F1 81 66
//! +0.351 ← C1 33 F1 81 66
//! +0.380 ← 83 F1 10 C1 E9 8F BD
//! ```
//! Our bytes are grouped into one line until something else happens; received bytes until a gap
//! of 5 ms or 32 bytes. The echo of our own bytes is logged like any received byte. Failures to
//! write the log are ignored: the log must never break the link.

use std::io::{self, Write};
use std::time::{Duration, Instant};

use crate::link::Link;

const GAP: Duration = Duration::from_millis(5);
const MAX_PER_LINE: usize = 32;

pub struct TraceLink<L: Link, W: Write> {
    inner: L,
    log: W,
    start: Instant,
    tx: Vec<u8>,
    tx_start: Instant,
    rx: Vec<u8>,
    rx_start: Instant,
    rx_last: Instant,
}

impl<L: Link, W: Write> TraceLink<L, W> {
    pub fn new(inner: L, log: W) -> Self {
        let now = Instant::now();
        TraceLink {
            inner,
            log,
            start: now,
            tx: Vec::new(),
            tx_start: now,
            rx: Vec::new(),
            rx_start: now,
            rx_last: now,
        }
    }

    pub fn inner(&self) -> &L {
        &self.inner
    }

    fn stamp(&self, at: Instant) -> String {
        format!("+{:.3}", at.duration_since(self.start).as_secs_f64())
    }

    fn line(&mut self, at: Instant, text: &str) {
        let line = format!("{} {}\n", self.stamp(at), text);
        let _ = self.log.write_all(line.as_bytes());
    }

    fn flush_tx(&mut self) {
        if !self.tx.is_empty() {
            let text = format!("→ {}", hex(&self.tx));
            self.line(self.tx_start, &text);
            self.tx.clear();
        }
    }

    fn flush_rx(&mut self) {
        if !self.rx.is_empty() {
            let text = format!("← {}", hex(&self.rx));
            self.line(self.rx_start, &text);
            self.rx.clear();
        }
    }

    fn flush(&mut self) {
        // Whichever started first goes first.
        if !self.rx.is_empty() && (self.tx.is_empty() || self.rx_start <= self.tx_start) {
            self.flush_rx();
            self.flush_tx();
        } else {
            self.flush_tx();
            self.flush_rx();
        }
    }

    /// Writes a free-text line (connection steps, errors).
    pub fn note(&mut self, text: &str) {
        self.flush();
        self.line(Instant::now(), text);
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|b| format!("{b:02X}"))
        .collect::<Vec<_>>()
        .join(" ")
}

impl<L: Link, W: Write> Link for TraceLink<L, W> {
    fn write(&mut self, bytes: &[u8]) -> io::Result<()> {
        self.flush_rx();
        if self.tx.is_empty() {
            self.tx_start = Instant::now();
        }
        self.tx.extend_from_slice(bytes);
        let result = self.inner.write(bytes);
        if let Err(e) = &result {
            self.note(&format!("! write error: {e}"));
        }
        result
    }

    fn read(&mut self, timeout: Duration) -> io::Result<Option<u8>> {
        self.flush_tx();
        let result = self.inner.read(timeout);
        match &result {
            Ok(Some(b)) => {
                let now = Instant::now();
                if !self.rx.is_empty() && (now - self.rx_last > GAP || self.rx.len() >= MAX_PER_LINE) {
                    self.flush_rx();
                }
                if self.rx.is_empty() {
                    self.rx_start = now;
                }
                self.rx.push(*b);
                self.rx_last = now;
            }
            Ok(None) => {}
            Err(e) => {
                let text = format!("! read error: {e}");
                self.note(&text);
            }
        }
        result
    }

    fn discard_input(&mut self) -> io::Result<()> {
        self.inner.discard_input()
    }

    fn set_break(&mut self, on: bool) -> io::Result<()> {
        self.note(if on { "break on" } else { "break off" });
        self.inner.set_break(on)
    }

    fn set_baud(&mut self, baud: u32) -> io::Result<()> {
        self.note(&format!("baud {baud}"));
        self.inner.set_baud(baud)
    }

    fn sleep(&mut self, d: Duration) {
        self.inner.sleep(d)
    }
}

impl<L: Link, W: Write> Drop for TraceLink<L, W> {
    fn drop(&mut self) {
        self.flush();
        let _ = self.log.flush();
    }
}
