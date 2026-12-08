//! A simulated OBD-II ECU on the K-line, at the byte level: it answers the wake-ups (fast init
//! and 5-baud), echoes like a K-K-L cable, frames answers like a real ECU and keeps its own clock,
//! so tests run instantly and still check the timing of the wake-up.
//!
//! The values are a generic warm petrol V6 at idle. They are made up for development and are
//! **not** data of any real car; the demo mode says so in the interface.

use std::collections::{BTreeSet, VecDeque};
use std::io;
use std::time::Duration;

use kline::bus::{BAUD, ZERO_BYTE_BAUD};
use kline::frame::{self, checksum, OBD_FUNCTIONAL, TESTER};
use kline::{Link, Protocol};

#[derive(Debug, Clone)]
pub struct SimConfig {
    /// The wake-up this ECU answers and the framing it uses.
    pub protocol: Protocol,
    /// Behave like a K-K-L cable: every byte we send comes back.
    pub echo: bool,
    pub address: u8,
    pub key_bytes: [u8; 2],
    /// Mode 01 PIDs (without the `00`/`20`/… bitmap PIDs).
    pub supported: BTreeSet<u8>,
    pub stored: Vec<u16>,
    pub pending: Vec<u16>,
    /// Freeze frame 0: the code that stored it.
    pub freeze_dtc: Option<u16>,
    /// PID 01 bytes C and D are derived from `monitors_*`; A from the stored codes.
    pub monitors_supported: u8,
    pub monitors_incomplete: u8,
    /// PID 01 exactly as given, instead of building it from the codes and monitors above.
    pub readiness: Option<[u8; 4]>,
    pub vin: Option<String>,
    /// Calibration IDs (16 bytes each, zero padded) and their CVNs.
    pub calids: Vec<String>,
    pub cvns: Vec<[u8; 4]>,
    /// Answer timing (P2) and the pause between several answer messages.
    pub p2: Duration,
    /// Pause between the bytes of one answer (P1). Real ECUs are slower than the line.
    pub p1: Duration,
    /// Answers a Consult II session (physical fast init to its own address). Made up: nothing is
    /// known yet about what a real ECM answers (`docs/protocol.md` §11).
    pub consult: Option<ConsultSim>,
    /// Refuse mode 04 with `7F 04 22` (conditions not correct), as with the engine running.
    pub refuse_clear: bool,
    /// Mode 06 results: test ID, component ID, test value, test limit. Empty: `06 00` is refused.
    pub tests: Vec<(u8, u8, u16, u16)>,
}

/// The made-up Consult II side of the simulated ECU.
#[derive(Debug, Clone)]
pub struct ConsultSim {
    pub key_bytes: [u8; 2],
    /// ECU ID returned by `1A 81` (5 characters).
    pub ecu_id: String,
    /// Local identifiers that answer `21 xx`.
    pub local_ids: BTreeSet<u8>,
    /// Common identifiers that answer `22 hh ll` (made up).
    pub cids: BTreeSet<u16>,
    /// The ECU restarts when asked for this common identifier: no answer, the session is gone.
    pub restarts_at: Option<u16>,
    /// Physical address the Consult II side answers; the OBD address if `None`.
    pub address: Option<u8>,
    /// Answer to `A3` after `E3` (count and records); no answer if `None`.
    pub codes: Option<Vec<u8>>,
}

impl SimConfig {
    /// The demo ECU: ISO 14230 fast init, a V6 with two O2 sensors per bank, two stored codes
    /// (EVAP large leak, bank 2 lean) and one pending (EVAP small leak). Made-up values.
    pub fn demo() -> Self {
        SimConfig {
            protocol: Protocol::Kwp2000Fast,
            echo: true,
            address: 0x10,
            key_bytes: [0xE9, 0x8F],
            supported: [
                0x01, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0C, 0x0D, 0x0E, 0x0F, 0x10, 0x11, 0x13,
                0x14, 0x15, 0x18, 0x19, 0x1C, 0x1F, 0x21,
            ]
            .into_iter()
            .collect(),
            stored: vec![0x0455, 0x0174],
            pending: vec![0x0456],
            freeze_dtc: Some(0x0174),
            // Catalyst, EVAP, O2 sensor, O2 heater supported; EVAP incomplete.
            monitors_supported: 0b0110_0101,
            monitors_incomplete: 0b0000_0100,
            readiness: None,
            vin: Some("JNRAS08U00X000000".into()),
            calids: vec!["SIMULATOR-0001".into()],
            cvns: vec![[0x12, 0x34, 0xAB, 0xCD]],
            p2: Duration::from_millis(30),
            p1: Duration::ZERO,
            consult: Some(ConsultSim {
                key_bytes: [0xEA, 0x8F],
                ecu_id: "1CG071".into(),
                local_ids: [0x01, 0x02, 0x10].into_iter().collect(),
                cids: [0x1101, 0x130D].into_iter().collect(),
                restarts_at: None,
                address: None,
                // As a pending P0327 might look: one code, a third byte of unknown meaning.
                codes: Some(vec![0x01, 0x03, 0x27, 0x00]),
            }),
            refuse_clear: false,
            // Made up. TID 07 (EVAP very small leak, max) over its limit, like the pending code;
            // TID 06 never ran since the codes were cleared.
            tests: vec![
                (0x01, 0x01, 0x0040, 0x0200),
                (0x02, 0x81, 0x0300, 0x0100),
                (0x05, 0x03, 0x0050, 0x00C8),
                (0x06, 0x83, 0x0000, 0x0000),
                (0x07, 0x03, 0x0104, 0x00C8),
                (0x09, 0x04, 0x0078, 0x0190),
                (0x29, 0x08, 0x0020, 0x0100),
                (0x2A, 0x88, 0x0090, 0x0010),
            ],
        }
    }

    /// The same ECU answering only the 5-baud init with ISO 9141-2 framing.
    pub fn iso9141() -> Self {
        SimConfig {
            protocol: Protocol::Iso9141,
            key_bytes: [0x08, 0x08],
            ..Self::demo()
        }
    }

    /// What the engine ECU of an Infiniti FX35 S50 2003 (VQ35DE) showed on 2026-12-02
    /// (`docs/DIARY.md`, 2026-12-02 morning): ISO 9141-2 only, key bytes `08 08`, address `10`, these PIDs,
    /// no VIN, two calibration IDs, answer bytes 16 ms apart. The engine values stay the
    /// simulator's own; CVNs were not read, so the simulator reports none.
    pub fn fx35_2003() -> Self {
        SimConfig {
            protocol: Protocol::Iso9141,
            key_bytes: [0x08, 0x08],
            supported: [
                0x01, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0C, 0x0D, 0x0E, 0x0F, 0x10, 0x11, 0x13,
                0x14, 0x15, 0x18, 0x19, 0x1C, 0x21,
            ]
            .into_iter()
            .collect(),
            stored: vec![],
            pending: vec![],
            freeze_dtc: None,
            readiness: Some([0x02, 0x06, 0x64, 0x20]),
            vin: None,
            calids: vec!["1CG071".into(), "RX1001".into()],
            cvns: vec![],
            // Bytes arrived 16 ms apart, one or two at a time (the cable's USB latency).
            p1: Duration::from_millis(16),
            // Not known yet whether it answers Consult II (§11): the probe will tell.
            consult: None,
            // Mode 06 not read on the car yet.
            tests: vec![],
            ..Self::demo()
        }
    }

    /// The same ECU answering only the 5-baud init with ISO 14230 framing.
    pub fn kwp_slow() -> Self {
        SimConfig {
            protocol: Protocol::Kwp2000Slow,
            ..Self::demo()
        }
    }
}

/// Faults to inject into the next answer.
#[derive(Debug, Clone, Copy, Default)]
pub struct Faults {
    /// Lose one byte in the middle of the next answer.
    pub drop_byte: bool,
    /// Spoil the checksum of the next answer.
    pub bad_checksum: bool,
    /// Never answer anything.
    pub silent: bool,
    /// Stop for 150 ms after the first byte of the next answer, then go on.
    pub stall: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum State {
    Idle,
    /// 5-baud init done, waiting for the inverted key byte 2.
    AwaitInvertedKb2,
    Session,
}

/// P3max: the ECU closes the session after 5 s without a request.
const SESSION_TIMEOUT: Duration = Duration::from_secs(5);
/// One byte at 10400 baud, 8N1.
const BYTE_TIME: Duration = Duration::from_micros(962);

pub struct SimEcu {
    pub cfg: SimConfig,
    pub faults: Faults,
    now: Duration,
    baud: u32,
    /// Line level changes made by the tester: (time, low).
    edges: Vec<(Duration, bool)>,
    /// Bytes for the tester, each with the pause before it (zero: already arrived).
    rx: VecDeque<(Duration, u8)>,
    /// The tester wrote while the ECU was still sending: its message is lost.
    garbled: bool,
    /// Bytes from the tester not yet understood, and when the first of them arrived.
    tx: Vec<u8>,
    tx_start: Duration,
    state: State,
    /// Session opened by a physical fast init (Consult II): the tester address it came from.
    consult_peer: Option<u8>,
    /// The CID put into identifier `81` by `AC` (C-8).
    consult_defined: Option<u16>,
    last_request: Duration,
    /// Every payload the ECU received, wake-up included: the allow-list test reads this.
    pub received: Vec<Vec<u8>>,
    /// Every byte written to the line at 10400 baud.
    pub wire: Vec<u8>,
    /// Why the last wake-up was ignored, for tests.
    pub rejected: Option<String>,
}

impl SimEcu {
    pub fn new(cfg: SimConfig) -> Self {
        SimEcu {
            cfg,
            faults: Faults::default(),
            now: Duration::ZERO,
            baud: BAUD,
            edges: Vec::new(),
            rx: VecDeque::new(),
            garbled: false,
            tx: Vec::new(),
            tx_start: Duration::ZERO,
            state: State::Idle,
            consult_peer: None,
            consult_defined: None,
            last_request: Duration::ZERO,
            received: Vec::new(),
            wire: Vec::new(),
            rejected: None,
        }
    }

    pub fn demo() -> Self {
        Self::new(SimConfig::demo())
    }

    /// Simulated time since the start.
    pub fn now(&self) -> Duration {
        self.now
    }

    pub fn in_session(&self) -> bool {
        self.state == State::Session && self.now - self.last_request <= SESSION_TIMEOUT
    }

    fn kwp(&self) -> bool {
        self.cfg.protocol != Protocol::Iso9141
    }

    fn low_at(&self, t: Duration) -> bool {
        self.edges
            .iter()
            .rev()
            .find(|(at, _)| *at <= t)
            .is_some_and(|(_, low)| *low)
    }

    /// Low pulses (start, end) from the recorded edges.
    fn pulses(&self) -> Vec<(Duration, Duration)> {
        let mut out = Vec::new();
        let mut start = None;
        for &(t, low) in &self.edges {
            match (low, start) {
                (true, None) => start = Some(t),
                (false, Some(s)) => {
                    out.push((s, t));
                    start = None;
                }
                _ => {}
            }
        }
        out
    }

    fn queue(&mut self, messages: Vec<Vec<u8>>) {
        if self.faults.silent {
            return;
        }
        for mut m in messages {
            if self.faults.bad_checksum {
                self.faults.bad_checksum = false;
                if let Some(last) = m.last_mut() {
                    *last = last.wrapping_add(1);
                }
            }
            if self.faults.drop_byte && m.len() > 3 {
                self.faults.drop_byte = false;
                m.remove(m.len() / 2);
            }
            let stall = std::mem::take(&mut self.faults.stall);
            for (j, b) in m.into_iter().enumerate() {
                // Every message starts after P2 (ISO 9141-2 needs the pause to separate them).
                let gap = match j {
                    0 => self.cfg.p2,
                    1 if stall => Duration::from_millis(150),
                    _ => self.cfg.p1,
                };
                self.rx.push_back((gap, b));
            }
        }
    }

    fn frame(&self, data: &[u8]) -> Vec<u8> {
        let mut m = if let Some(peer) = self.consult_peer {
            let own = self
                .cfg
                .consult
                .as_ref()
                .and_then(|c| c.address)
                .unwrap_or(self.cfg.address);
            vec![0x80 | data.len() as u8, peer, own]
        } else if self.kwp() {
            vec![0x80 | data.len() as u8, TESTER, self.cfg.address]
        } else {
            vec![
                frame::ISO9141_RESPONSE[0],
                frame::ISO9141_RESPONSE[1],
                self.cfg.address,
            ]
        };
        m.extend_from_slice(data);
        m.push(checksum(&m));
        m
    }

    /// The 5-baud address, once ten bits have passed since the start bit.
    fn check_slow_init(&mut self) {
        if self.state != State::Idle {
            return;
        }
        let bit = Duration::from_millis(200);
        let Some(&(start, _)) = self.edges.iter().find(|(_, low)| *low) else {
            return;
        };
        if self.now < start + bit * 10 {
            return;
        }
        let sample = |i: u32| self.low_at(start + bit * i + bit / 2);
        let mut address = 0u8;
        for i in 0..8 {
            if !sample(i + 1) {
                address |= 1 << i;
            }
        }
        let framed = sample(0) && !sample(9);
        self.edges.clear();
        if !framed || address != OBD_FUNCTIONAL {
            self.rejected = Some(format!("5-baud address {address:02X}"));
            return;
        }
        if self.cfg.protocol == Protocol::Kwp2000Fast || self.faults.silent {
            self.rejected = Some("5-baud init not supported".into());
            return;
        }
        let [kb1, kb2] = self.cfg.key_bytes;
        self.rx.push_back((Duration::from_millis(60), 0x55));
        self.rx.push_back((Duration::from_millis(10), kb1));
        self.rx.push_back((Duration::from_millis(10), kb2));
        self.state = State::AwaitInvertedKb2;
    }

    /// A wake-up pulse ends an open session: whatever comes next is a new wake-up.
    fn line_held_low(&mut self) {
        if self.state == State::Session {
            self.state = State::Idle;
            self.consult_peer = None;
            self.tx.clear();
        }
    }

    /// Lets time pass: queued bytes arrive in order, each after its own pause.
    fn advance(&mut self, d: Duration) {
        self.now += d;
        let mut left = d;
        for (gap, _) in self.rx.iter_mut() {
            if left.is_zero() {
                break;
            }
            let take = (*gap).min(left);
            *gap -= take;
            left -= take;
        }
    }

    /// Takes complete messages out of `tx`.
    fn process(&mut self) {
        if std::mem::take(&mut self.garbled) {
            // Two senders at once: neither message survives.
            self.tx.clear();
            return;
        }
        if self.state == State::AwaitInvertedKb2 {
            if let Some(&b) = self.tx.first() {
                self.tx.remove(0);
                if b == !self.cfg.key_bytes[1] {
                    self.rx.push_back((Duration::from_millis(30), !OBD_FUNCTIONAL));
                    self.state = State::Session;
                    self.last_request = self.now;
                } else {
                    self.state = State::Idle;
                }
            }
        }
        while !self.tx.is_empty() {
            let (payload, used) = if self.kwp() || self.state == State::Idle || self.consult_peer.is_some() {
                let Some(total) = frame::kwp_total_len(&self.tx) else {
                    return;
                };
                if self.tx.len() < total {
                    return;
                }
                let msg: Vec<u8> = self.tx.drain(..total).collect();
                let physical = msg[0] & 0xC0 == 0x80;
                match frame::parse_kwp(&msg) {
                    Ok(p) if !physical && p.target == Some(OBD_FUNCTIONAL) && p.source == Some(TESTER) => {
                        if p.data == [0x81] {
                            self.consult_peer = None;
                        }
                        (p.data, true)
                    }
                    Ok(p)
                        if physical
                            && self.cfg.consult.is_some()
                            && p.target
                                == Some(
                                    self.cfg
                                        .consult
                                        .as_ref()
                                        .and_then(|c| c.address)
                                        .unwrap_or(self.cfg.address),
                                ) =>
                    {
                        if p.data == [0x81] {
                            self.consult_peer = p.source;
                        } else if self.consult_peer.is_none() || self.consult_peer != p.source {
                            continue;
                        }
                        (p.data, true)
                    }
                    _ => (Vec::new(), false),
                }
            } else {
                // ISO 9141-2: the tester has written the whole message before it reads.
                let msg: Vec<u8> = std::mem::take(&mut self.tx);
                let ok = msg.len() >= 5
                    && msg[..3] == frame::ISO9141_REQUEST
                    && checksum(&msg[..msg.len() - 1]) == msg[msg.len() - 1];
                if ok {
                    (msg[3..msg.len() - 1].to_vec(), true)
                } else {
                    (Vec::new(), false)
                }
            };
            if !used {
                continue;
            }
            self.received.push(payload.clone());
            self.handle(&payload);
        }
    }

    fn handle(&mut self, payload: &[u8]) {
        if payload == [0x81] {
            self.start_communication();
            return;
        }
        if !self.in_session() {
            self.state = State::Idle;
            self.consult_peer = None;
            return;
        }
        self.last_request = self.now;
        let restart = self.cfg.consult.as_ref().and_then(|c| c.restarts_at);
        if self.consult_peer.is_some()
            && matches!(*payload, [0x22, hi, lo] | [0x22, hi, lo, 0x04, 0x01] | [0xAC, 0x81, 0x02, hi, lo]
                if Some(u16::from(hi) << 8 | u16::from(lo)) == restart)
        {
            self.state = State::Idle;
            self.consult_peer = None;
            return;
        }
        let answers = if self.consult_peer.is_some() {
            self.consult_answer(payload)
        } else {
            self.answer(payload)
        };
        let framed = answers.iter().map(|d| self.frame(d)).collect();
        self.queue(framed);
        // StopCommunication: the session ends once the answer is out.
        if self.consult_peer.is_some() && payload == [0x82] {
            self.state = State::Idle;
            self.consult_peer = None;
        }
    }

    fn start_communication(&mut self) {
        let pulses = self.pulses();
        self.edges.clear();
        let consult = self.consult_peer.is_some();
        if !consult && self.cfg.protocol != Protocol::Kwp2000Fast {
            self.rejected = Some("fast init not supported".into());
            return;
        }
        // The wake-up: last low pulse 25 ± 1 ms, then 25 ± 2 ms high before the first byte,
        // after at least 300 ms of quiet line (ISO 14230-2 TiniL, TWuP, W5).
        let Some(&(start, end)) = pulses.last() else {
            self.rejected = Some("no wake-up pulse".into());
            return;
        };
        let low = end - start;
        let high = self.tx_start.saturating_sub(end);
        let quiet = match pulses.len() {
            1 => start,
            n => start - pulses[n - 2].1,
        };
        let ms = Duration::from_millis;
        let ok = low >= ms(24) && low <= ms(26) && high >= ms(23) && high <= ms(27) && quiet >= ms(300);
        if !ok {
            self.rejected = Some(format!("wake-up low {low:?}, high {high:?}, quiet {quiet:?}"));
            return;
        }
        self.state = State::Session;
        self.last_request = self.now;
        let [kb1, kb2] = match &self.cfg.consult {
            Some(c) if consult => c.key_bytes,
            _ => self.cfg.key_bytes,
        };
        let m = self.frame(&[0xC1, kb1, kb2]);
        self.queue(vec![m]);
    }

    fn engine(&self, pid: u8) -> Option<Vec<u8>> {
        let t = self.now.as_secs_f64();
        let wave = |period: f64| (t * std::f64::consts::TAU / period).sin();
        let ect = (60.0 + t / 4.0).min(84.0);
        let warm = ect >= 70.0;
        let rpm = 690.0 + 12.0 * wave(3.1);
        let v = |x: f64| x.round().clamp(0.0, 255.0) as u8;
        let w = |x: f64| {
            let r = x.round().clamp(0.0, 65535.0) as u16;
            vec![(r >> 8) as u8, r as u8]
        };
        let o2 = |phase: f64| {
            if warm {
                if (t * 1.3 + phase).sin() > 0.0 {
                    0.78
                } else {
                    0.12
                }
            } else {
                0.45
            }
        };
        Some(match pid {
            0x01 if self.cfg.readiness.is_some() => self.cfg.readiness.map(Vec::from)?,
            0x01 => {
                let a = (self.cfg.stored.len() as u8).min(0x7F)
                    | if self.cfg.stored.is_empty() { 0 } else { 0x80 };
                vec![a, 0x07, self.cfg.monitors_supported, self.cfg.monitors_incomplete]
            }
            0x03 => vec![if warm { 0x02 } else { 0x01 }, 0x00],
            0x04 => vec![v(18.0 * 2.55 + 2.0 * wave(2.3))],
            0x05 => vec![v(ect + 40.0)],
            0x06 => vec![v(128.0 + 4.0 * wave(1.7))],
            0x07 => vec![v(128.0 + 3.0)],
            0x08 => vec![v(128.0 + 5.0 * wave(1.9))],
            0x09 => vec![v(128.0 + 14.0)],
            0x0C => w(rpm * 4.0),
            0x0D => vec![0],
            0x0E => vec![v((10.0 + 1.5 * wave(2.9) + 64.0) * 2.0)],
            0x0F => vec![v(31.0 + 40.0)],
            0x10 => w((3.2 + 0.15 * wave(2.3)) * 100.0),
            0x11 => vec![v(12.5 * 2.55)],
            0x13 => vec![0x33],
            0x14 => vec![v(o2(0.0) / 0.005), 0xFF],
            0x15 => vec![v(0.62 / 0.005), 0xFF],
            0x18 => vec![v(o2(1.3) / 0.005), 0xFF],
            0x19 => vec![v(0.64 / 0.005), 0xFF],
            0x1C => vec![0x01],
            0x1F => w(t),
            0x21 => w(0.0),
            _ => return None,
        })
    }

    fn bitmap(&self, base: u8, set: &BTreeSet<u8>) -> Vec<u8> {
        let mut bits = [0u8; 4];
        for &p in set {
            if p > base && p <= base.saturating_add(0x20) {
                let i = (p - base - 1) as usize;
                bits[i / 8] |= 0x80 >> (i % 8);
            }
        }
        // Last bit: the next range has something.
        if set.iter().any(|&p| p > base.saturating_add(0x20)) {
            bits[3] |= 0x01;
        }
        bits.to_vec()
    }

    fn dtc_messages(&self, sid: u8, codes: &[u16]) -> Vec<Vec<u8>> {
        let mut out = Vec::new();
        let mut chunks: Vec<&[u16]> = codes.chunks(3).collect();
        if chunks.is_empty() {
            chunks.push(&[]);
        }
        for chunk in chunks {
            let mut m = vec![sid];
            for i in 0..3 {
                let c = chunk.get(i).copied().unwrap_or(0);
                m.extend([(c >> 8) as u8, c as u8]);
            }
            out.push(m);
        }
        out
    }

    /// VIN: 17 characters after 3 zero bytes (20 bytes, five messages).
    fn vin_bytes(text: &str) -> Vec<u8> {
        let mut bytes = vec![0u8; 20usize.saturating_sub(text.len())];
        bytes.extend(text.bytes().take(20));
        bytes
    }

    /// Calibration IDs: 16 bytes each, zero padded at the end.
    fn calid_bytes(ids: &[String]) -> Vec<u8> {
        ids.iter()
            .flat_map(|id| {
                let mut b: Vec<u8> = id.bytes().take(16).collect();
                b.resize(16, 0);
                b
            })
            .collect()
    }

    fn info_messages(info: u8, bytes: &[u8]) -> Vec<Vec<u8>> {
        bytes
            .chunks(4)
            .enumerate()
            .map(|(i, c)| {
                let mut m = vec![0x49, info, (i + 1) as u8];
                m.extend_from_slice(c);
                m
            })
            .collect()
    }

    /// Consult II answers (made up, see [`ConsultSim`]).
    fn consult_answer(&mut self, payload: &[u8]) -> Vec<Vec<u8>> {
        let Some(c) = self.cfg.consult.clone() else {
            return vec![];
        };
        match *payload {
            // C-19, made up: `14` clears the codes and answers `54`, as on the captured Nissan ECM.
            [0x14] => {
                if let Some(cs) = self.cfg.consult.as_mut() {
                    cs.codes = Some(vec![0x00]);
                }
                vec![vec![0x54]]
            }
            [0xA3] => match &c.codes {
                Some(codes) => {
                    let mut m = vec![0xE3];
                    m.extend(codes);
                    vec![m]
                }
                None => Vec::new(),
            },
            [0x1A, 0x81] => {
                // As the FX35 ECM: `5A` and the characters, no echo of `81`.
                let mut m = vec![0x5A];
                m.extend(c.ecu_id.bytes());
                vec![m]
            }
            // Made up: answers only the four-byte form (C-6); the FX35 refused the short one.
            [0x21, id, 0x04, 0x01] if c.local_ids.contains(&id) => {
                // Engine speed, coolant and a counter, packed in made-up ways per identifier.
                let rpm = self.engine(0x0C).unwrap_or_default();
                let ect = self.engine(0x05).unwrap_or_default();
                let mut m = vec![0x61, id];
                m.extend(rpm);
                m.extend(ect);
                m.push(id);
                vec![m]
            }
            // CID bitmaps as the FX35 ECM has them (C-11), made from the made-up CIDs: one chain per
            // `1x00` page that has any.
            [0x22, hi, lo, 0x04, 0x01] if lo & 0x1F == 0 => {
                let base = u16::from(hi) << 8 | u16::from(lo);
                let page = base & 0xFF00;
                let mut bits = 0u32;
                for &x in c.cids.iter().filter(|&&x| x & 0xFF00 == page) {
                    if x > base && x < base + 0x20 {
                        bits |= 1 << (32 - (x - base));
                    } else if x > base + 0x20 {
                        bits |= 1;
                    }
                }
                let first = c.cids.iter().any(|&x| x & 0xFF00 == page);
                if bits == 0 && !(first && lo == 0) {
                    vec![vec![0x7F, 0x22, 0x12]]
                } else {
                    let mut m = vec![0x62, hi, lo];
                    m.extend(bits.to_be_bytes());
                    vec![m]
                }
            }
            [0x22, hi, lo] | [0x22, hi, lo, 0x04, 0x01]
                if c.cids.contains(&(u16::from(hi) << 8 | u16::from(lo))) =>
            {
                let mut m = vec![0x62, hi, lo];
                m.extend(self.engine(0x0C).unwrap_or_default());
                vec![m]
            }
            [0xAC, 0x81, 0x02, hi, lo] if c.cids.contains(&(u16::from(hi) << 8 | u16::from(lo))) => {
                self.consult_defined = Some(u16::from(hi) << 8 | u16::from(lo));
                vec![vec![0xEC, 0x81]]
            }
            [0x21, 0x81, 0x04, 0x01] if self.consult_defined.is_some() => {
                let mut m = vec![0x61, 0x81];
                m.extend(self.engine(0x0C).unwrap_or_default());
                vec![m]
            }
            [0x82] => vec![vec![0xC2]],
            [sid, ..] => vec![vec![0x7F, sid, 0x12]],
            [] => vec![],
        }
    }

    /// Data of the answer messages (without framing).
    fn answer(&mut self, payload: &[u8]) -> Vec<Vec<u8>> {
        let freeze_pids: BTreeSet<u8> = if self.cfg.freeze_dtc.is_some() {
            [0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x0C, 0x0D, 0x11]
                .into_iter()
                .collect()
        } else {
            BTreeSet::new()
        };
        match *payload {
            [0x01, pid] if pid % 0x20 == 0 => {
                if pid == 0 || self.cfg.supported.iter().any(|&p| p > pid) {
                    let mut m = vec![0x41, pid];
                    m.extend(self.bitmap(pid, &self.cfg.supported));
                    vec![m]
                } else {
                    vec![]
                }
            }
            [0x01, pid] if self.cfg.supported.contains(&pid) => match self.engine(pid) {
                Some(d) => {
                    let mut m = vec![0x41, pid];
                    m.extend(d);
                    vec![m]
                }
                None => vec![],
            },
            [0x01, _] => vec![],
            [0x02, 0x00, 0x00] => {
                let mut m = vec![0x42, 0x00, 0x00];
                m.extend(self.bitmap(0, &freeze_pids));
                vec![m]
            }
            [0x02, 0x02, 0x00] => {
                let c = self.cfg.freeze_dtc.unwrap_or(0);
                vec![vec![0x42, 0x02, 0x00, (c >> 8) as u8, c as u8]]
            }
            [0x02, pid, 0x00] if freeze_pids.contains(&pid) => {
                // The moment the code was stored: a warm engine at 2500 rpm, light load.
                let d = match pid {
                    0x03 => vec![0x02, 0x00],
                    0x04 => vec![0x40],
                    0x05 => vec![0x7A],
                    0x06 => vec![0x9C],
                    0x07 => vec![0x94],
                    0x0C => vec![0x27, 0x10],
                    0x0D => vec![0x46],
                    0x11 => vec![0x26],
                    _ => vec![],
                };
                let mut m = vec![0x42, pid, 0x00];
                m.extend(d);
                vec![m]
            }
            [0x02, ..] => vec![],
            [0x04] if self.cfg.refuse_clear => vec![vec![0x7F, 0x04, 0x22]],
            [0x04] => {
                self.cfg.stored.clear();
                self.cfg.pending.clear();
                self.cfg.freeze_dtc = None;
                for t in &mut self.cfg.tests {
                    t.2 = 0;
                    t.3 = 0;
                }
                self.cfg.monitors_incomplete = self.cfg.monitors_supported;
                if let Some(r) = self.cfg.readiness.as_mut() {
                    r[0] = 0;
                }
                vec![vec![0x44]]
            }
            [0x06, base] if base % 0x20 == 0 => {
                let set: BTreeSet<u8> = self.cfg.tests.iter().map(|t| t.0).collect();
                if set.iter().all(|&t| t <= base) {
                    return vec![vec![0x7F, 0x06, 0x12]];
                }
                // As the FX35 sends it: a CID byte FF before the bitmap (2026-12-04).
                let mut m = vec![0x46, base, 0xFF];
                m.extend(self.bitmap(base, &set));
                vec![m]
            }
            [0x06, tid] => {
                let msgs: Vec<Vec<u8>> = self
                    .cfg
                    .tests
                    .iter()
                    .filter(|t| t.0 == tid)
                    .map(|&(_, cid, v, l)| {
                        vec![0x46, tid, cid, (v >> 8) as u8, v as u8, (l >> 8) as u8, l as u8]
                    })
                    .collect();
                if msgs.is_empty() {
                    vec![vec![0x7F, 0x06, 0x12]]
                } else {
                    msgs
                }
            }
            [0x03] => self.dtc_messages(0x43, &self.cfg.stored),
            [0x07] => self.dtc_messages(0x47, &self.cfg.pending),
            [0x09, 0x00] => {
                let mut set = BTreeSet::new();
                if self.cfg.vin.is_some() {
                    set.extend([0x01, 0x02]);
                }
                if !self.cfg.calids.is_empty() {
                    set.extend([0x03, 0x04]);
                }
                if !self.cfg.cvns.is_empty() {
                    set.extend([0x05, 0x06]);
                }
                if set.is_empty() {
                    return vec![vec![0x7F, 0x09, 0x12]];
                }
                let mut m = vec![0x49, 0x00, 0x01];
                m.extend(self.bitmap(0, &set));
                vec![m]
            }
            [0x09, 0x02] => match &self.cfg.vin {
                Some(v) => Self::info_messages(0x02, &Self::vin_bytes(v)),
                None => vec![],
            },
            [0x09, 0x04] if !self.cfg.calids.is_empty() => {
                Self::info_messages(0x04, &Self::calid_bytes(&self.cfg.calids))
            }
            [0x09, 0x06] if !self.cfg.cvns.is_empty() => Self::info_messages(0x06, &self.cfg.cvns.concat()),
            [sid, ..] => vec![vec![0x7F, sid, 0x11]],
            [] => vec![],
        }
    }
}

impl Link for SimEcu {
    fn write(&mut self, bytes: &[u8]) -> io::Result<()> {
        if self.baud == ZERO_BYTE_BAUD {
            // Start bit and eight zero bits: 25 ms low.
            if bytes.contains(&0x00) {
                self.line_held_low();
                self.edges.push((self.now, true));
                self.edges.push((self.now + Duration::from_micros(25_000), false));
            }
            return Ok(());
        }
        if self.baud != BAUD {
            return Ok(());
        }
        for &b in bytes {
            if self.tx.is_empty() {
                self.tx_start = self.now;
            }
            self.wire.push(b);
            // Bytes still to come from the ECU: it is talking, and our byte collides with its.
            let collision = self.rx.iter().any(|(gap, _)| !gap.is_zero());
            if collision {
                self.garbled = true;
            }
            if self.cfg.echo {
                self.rx
                    .push_back((Duration::ZERO, if collision { b ^ 0x5A } else { b }));
            }
            self.tx.push(b);
            self.advance(BYTE_TIME);
        }
        Ok(())
    }

    fn read(&mut self, timeout: Duration) -> io::Result<Option<u8>> {
        self.check_slow_init();
        // The tester reads only after its message is complete; its echo is already queued, so
        // the answer lands after it.
        self.process();
        match self.rx.front().copied() {
            Some((gap, _)) if gap > timeout => {
                self.advance(timeout);
                Ok(None)
            }
            Some((gap, b)) => {
                self.advance(gap);
                self.rx.pop_front();
                self.advance(BYTE_TIME);
                Ok(Some(b))
            }
            None => {
                self.advance(timeout);
                self.check_slow_init();
                Ok(None)
            }
        }
    }

    /// Drops what has arrived; bytes the ECU is still sending keep coming, as on a real line.
    fn discard_input(&mut self) -> io::Result<()> {
        while self.rx.front().is_some_and(|(gap, _)| gap.is_zero()) {
            self.rx.pop_front();
        }
        Ok(())
    }

    fn set_break(&mut self, on: bool) -> io::Result<()> {
        if on && self.cfg.echo {
            // A K-K-L cable reads the low line as a zero byte with a framing error.
            self.rx.push_back((Duration::ZERO, 0x00));
        }
        if on {
            self.line_held_low();
        }
        if self.low_at(self.now) != on || self.edges.is_empty() {
            self.edges.push((self.now, on));
        }
        Ok(())
    }

    fn set_baud(&mut self, baud: u32) -> io::Result<()> {
        self.baud = baud;
        Ok(())
    }

    fn sleep(&mut self, d: Duration) {
        self.advance(d);
    }
}
