//! Nissan Consult II on the engine ECU: the read-only probe of `docs/protocol.md` §11.
//!
//! Consult II runs over the same K-line as OBD-II, as KWP2000 addressed to one ECU. Which local
//! identifiers the FX35 ECM has, and what is in them, is not known yet: the probe asks each once
//! and records every answer. Nothing here gives a byte a meaning.
//!
//! The requests are values of [`ConsultRequest`]; [`is_allowed`] is the allow-list approved for
//! the probe and live data (C-1…C-6, C-9…C-11). Everything that changes the ECU — session change,
//! reset, clearing codes, security access, definitions, reads by memory address, writes, actuator
//! control, routines, programming — has no variant here. The blind number probes of C-7 and C-8
//! (`22 hh ll`, `AC 81 02 hh ll`) were taken out in 0.15.0 (C-11).

use std::fmt::Write as _;
use std::time::Duration;

use kline::frame::Address;
use kline::{Bus, Error, Link, Wake};

/// Physical address of the engine ECU (ECM) [NISPROG].
pub const ECM: u8 = 0x10;
/// Physical address of the transmission ECU (TCM) in Nissan tools (C-12, docs/protocol.md §11.10).
/// Not confirmed on the FX35 before the first C-12 run.
pub const TCM: u8 = 0x18;
/// ABS/VDC ECU in Nissan tools (C-13, §11.11); a 2003 FX35 owner reached it with NDS II.
pub const ABS: u8 = 0x28;
/// AWD (ALL MODE 4WD) ECU in Nissan tools (C-13); not confirmed on the FX35.
pub const AWD: u8 = 0x22;
/// The units other than the engine ECU a first look may wake (C-12, C-13).
pub const UNITS: [u8; 3] = [TCM, ABS, AWD];
/// Tester address Nissan tools use [NISPROG].
pub const TESTER: u8 = 0xFC;
/// The OBD tester address, tried second (our choice, §11 C-1).
pub const TESTER_OBD: u8 = 0xF1;
/// Silence that ends an open session: P3max (5 s, ISO 14230-2 / ISO 9141-2) and a margin.
pub const SESSION_END: Duration = Duration::from_millis(5500);

/// Pause before the second wake-up of another unit. On the FX35 (2026-12-05) the first fast init to
/// the TCM or AWD ECU right after an OBD session sometimes got only the cable's echo and the next one
/// answered; nothing is open while a wake-up goes unanswered, so one more is safe.
pub const WAKE_RETRY: Duration = Duration::from_secs(2);

/// Testers to wake `ecu` from, in order: the ECM from `FC` then `F1`; another unit from `FC` only,
/// twice (no unverified tester address on a new unit).
fn wake_testers(ecu: u8) -> &'static [u8] {
    if ecu == ECM {
        &[TESTER, TESTER_OBD]
    } else {
        &[TESTER, TESTER]
    }
}

/// A Consult II request of the probe.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConsultRequest {
    /// `1A 81`: ECU ID.
    EcuId,
    /// `1A 80`…`1A 9F`: identification records.
    Identification(u8),
    /// `21 xx`: data of one local identifier.
    LocalData(u8),
    /// `21 xx 04 01`: the same in the form nisprog uses on Nissan ECMs (C-6) [NISPROG].
    LocalDataNissan(u8),
    /// `22 hh ll 04 01`: one common identifier, `1000`…`15FF`, with the tail Nissan tools send
    /// (C-9) [PCCAR].
    CommonDataNissan(u16),
    /// `82`: end the session.
    Stop,
}

impl ConsultRequest {
    pub fn payload(&self) -> Vec<u8> {
        match *self {
            ConsultRequest::EcuId => vec![0x1A, 0x81],
            ConsultRequest::Identification(x) => vec![0x1A, x],
            ConsultRequest::LocalData(x) => vec![0x21, x],
            ConsultRequest::LocalDataNissan(x) => vec![0x21, x, 0x04, 0x01],
            ConsultRequest::CommonDataNissan(x) => vec![0x22, (x >> 8) as u8, x as u8, 0x04, 0x01],
            ConsultRequest::Stop => vec![0x82],
        }
    }
}

/// Common identifiers that restart the FX35 ECM when read (`docs/DIARY.md`, 2026-12-04): no
/// answer, then the fuel pump primes as after switching the ignition on. With the engine running
/// that stalls it (2026-12-02). Never sent, in any form. The 12E8…14FB ones came from the probe
/// of 12E1…14FC on the evening of 2026-12-04: in the tables past 12E0 and 1455 every fourth or
/// eighth CID restarts the ECM.
pub const RESTARTS_ECU: [u16; 25] = [
    0x12AF, 0x12BF, 0x12DF, 0x12E8, 0x12EC, 0x12F4, 0x12FC, 0x1456, 0x1466, 0x1486, 0x148F, 0x1493, 0x149B,
    0x14A3, 0x14AB, 0x14B3, 0x14BB, 0x14C3, 0x14CB, 0x14D3, 0x14DB, 0x14E3, 0x14EB, 0x14F3, 0x14FB,
];

/// The local identifiers that answered on the FX35 ECM with the Nissan tail (C-6): `00`…`05`.
pub const SHORT_LAST_LOCAL: u8 = 0x05;

/// Engine ECU IDs (`1A 81`) whose C-10 list is verified: live data reads nothing from another ECU.
pub const VERIFIED_ECM_IDS: [&str; 1] = ["1CG071"];

impl ConsultRequest {
    /// The common identifier this request is about, if any.
    pub fn cid(&self) -> Option<u16> {
        match *self {
            ConsultRequest::CommonDataNissan(x) => Some(x),
            _ => None,
        }
    }
}

/// Is this payload on the Consult II allow-list (§11.1)? StartCommunication (`81`) belongs to the
/// wake-up and is allowed too. CIDs known to restart the ECU are refused in every form.
pub fn is_allowed(payload: &[u8]) -> bool {
    let cid = match *payload {
        [0x22, hi, lo, ..] => Some(u16::from(hi) << 8 | u16::from(lo)),
        _ => None,
    };
    if cid.is_some_and(|c| RESTARTS_ECU.contains(&c)) {
        return false;
    }
    matches!(
        payload,
        [0x81]
            | [0x1A, 0x80..=0x9F]
            | [0x21, _]
            | [0x21, _, 0x04, 0x01]
            | [0x22, 0x10..=0x15, _, 0x04, 0x01]
            | [0x82]
    )
}

/// What the ECU said to one request.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Reply {
    /// Positive answer: the whole data, service byte included.
    Positive(Vec<u8>),
    /// `7F sid code`.
    Negative(u8),
    /// Nothing within P2.
    Silent,
    /// The exchange failed (checksum, framing, echo) twice.
    Failed(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    pub request: Vec<u8>,
    pub reply: Reply,
}

/// Everything the probe saw.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Probe {
    /// The ECU asked: [`ECM`] or one of [`UNITS`].
    pub ecu: u8,
    /// Tester address the ECU answered (`None`: no answer to either).
    pub tester: Option<u8>,
    pub key_bytes: Option<[u8; 2]>,
    /// What the wake-ups heard when nothing answered.
    pub no_answer: Vec<String>,
    pub entries: Vec<Entry>,
    pub end: End,
    /// CIDs after which the ECU went quiet and had to be woken again (it restarted); each one was
    /// skipped and the probe went on.
    pub restarts: Vec<u16>,
    /// CIDs the ECU listed in its bitmaps (C-11), in order.
    pub listed: Vec<u16>,
}

/// How a probe ended. Whatever the end, what was heard so far stays in the report.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub enum End {
    #[default]
    Complete,
    /// Stopped from the program.
    Stopped,
    /// Two requests in a row without an answer: the ECU may have restarted. The last request.
    EcuSilent(Vec<u8>),
    /// The port failed (cable unplugged, adapter lost power).
    PortError(String),
}

impl Probe {
    /// The last common identifier requested.
    pub fn last_cid(&self) -> Option<u16> {
        self.entries.iter().rev().find_map(|e| match e.request[..] {
            [0x22, hi, lo, 0x04, 0x01] => Some(u16::from(hi) << 8 | u16::from(lo)),
            _ => None,
        })
    }

    /// ECU ID from `1A 81`: the printable characters after `5A`. The FX35 2003 ECM answers
    /// `5A 31 43 47 30 37 31`, "1CG071" — the same as its OBD calibration ID [FX35].
    pub fn ecu_id(&self) -> Option<String> {
        self.entries
            .iter()
            .find_map(|e| match (&e.request[..], &e.reply) {
                ([0x1A, 0x81], Reply::Positive(d)) if d.len() > 1 => {
                    let s: String = d[1..]
                        .iter()
                        .filter(|b| b.is_ascii_graphic())
                        .map(|&b| b as char)
                        .collect();
                    (!s.is_empty()).then_some(s)
                }
                _ => None,
            })
    }

    /// Local identifiers that gave a positive answer, with its length.
    pub fn local_ids(&self) -> Vec<(u8, usize)> {
        self.entries
            .iter()
            .filter_map(|e| match (&e.request[..], &e.reply) {
                ([0x21, id, ..], Reply::Positive(d)) => Some((*id, d.len())),
                _ => None,
            })
            .collect()
    }

    /// Common identifiers that gave a positive answer (each once), bitmaps left out.
    pub fn cids(&self) -> Vec<u16> {
        let mut out: Vec<u16> = self
            .entries
            .iter()
            .filter_map(|e| match (&e.request[..], &e.reply) {
                ([0x22, hi, lo, 0x04, 0x01], Reply::Positive(_)) => {
                    Some(u16::from(*hi) << 8 | u16::from(*lo))
                }
                _ => None,
            })
            .filter(|&c| !is_bitmap(c))
            .collect();
        out.dedup();
        out.sort_unstable();
        out.dedup();
        out
    }

    /// The report file: one line per request, bytes in hex. Runs of the same refusal (or silence)
    /// in a row are one line with their range and count.
    pub fn to_text(&self) -> String {
        let mut s = String::new();
        let hex = |b: &[u8]| b.iter().map(|x| format!("{x:02X}")).collect::<Vec<_>>().join(" ");
        match (self.tester, self.key_bytes) {
            (Some(t), Some(kb)) => {
                let _ = writeln!(
                    s,
                    "session: ECU {:02X}, tester {t:02X}, key bytes {}",
                    self.ecu,
                    hex(&kb)
                );
            }
            _ => {
                let _ = writeln!(s, "session: no answer");
                for n in &self.no_answer {
                    let _ = writeln!(s, "  {n}");
                }
            }
        }
        let text = |e: &Entry| match &e.reply {
            Reply::Positive(d) => hex(d),
            Reply::Negative(c) => format!("7F {:02X} {c:02X} (refused)", e.request[0]),
            Reply::Silent => "no answer".into(),
            Reply::Failed(why) => format!("failed: {why}"),
        };
        let same = |a: &Entry, b: &Entry| {
            !matches!(a.reply, Reply::Positive(_) | Reply::Failed(_))
                && a.reply == b.reply
                && a.request.len() == b.request.len()
                && a.request[0] == b.request[0]
        };
        let mut i = 0;
        while i < self.entries.len() {
            let first = &self.entries[i];
            let mut j = i + 1;
            while j < self.entries.len() && same(first, &self.entries[j]) {
                j += 1;
            }
            if j - i > 2 {
                let last = &self.entries[j - 1];
                let _ = writeln!(
                    s,
                    "{} … {} -> {} (×{})",
                    hex(&first.request),
                    hex(&last.request),
                    text(first),
                    j - i
                );
            } else {
                for e in &self.entries[i..j] {
                    let _ = writeln!(s, "{} -> {}", hex(&e.request), text(e));
                }
            }
            i = j;
        }
        if !self.listed.is_empty() {
            let list: Vec<String> = self.listed.iter().map(|c| format!("{c:04X}")).collect();
            let _ = writeln!(s, "listed in the bitmaps ({}): {}", list.len(), list.join(" "));
        }
        for c in &self.restarts {
            let _ = writeln!(
                s,
                "no valid answer to CID {c:04X}: the ECU may have restarted; nothing more was sent"
            );
        }
        let _ = match &self.end {
            End::Complete => writeln!(s, "end: complete"),
            End::Stopped => writeln!(s, "end: stopped from the program"),
            End::EcuSilent(r) => writeln!(s, "end: no valid answer to {}; it may have restarted", hex(r)),
            End::PortError(e) => writeln!(s, "end: port error: {e}"),
        };
        s
    }
}

/// Which probe to run.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// C-1…C-6 as they stand since 0.20.0: the ECU ID and the local identifiers `00`…`05` (Nissan
    /// tail) that answered on the FX35.
    Short,
    /// Research mode (§11.12): the original C-1…C-6 sweep, identification records `1A 80`…`1A 9F` and
    /// every local identifier `21 xx`, `21 xx 04 01`.
    ShortFull,
    /// C-11: the CID bitmaps `1000`, `1100`, … `1500` and their chains, then each CID they list,
    /// as `22 hh ll 04 01`. Nothing the ECU does not list is asked. The listed CIDs that answer are
    /// read twice more, so values that move show it in one report.
    Bitmaps,
    /// C-12, C-13: another unit (one of [`UNITS`]): ECU ID and its bitmaps for `11xx`–`13xx`. With
    /// `true` (research mode, §11.12) also the CIDs it lists, each three times.
    Unit(u8, bool),
}

/// First bitmap of each chain (C-11). `10xx` is refused on the FX35; `15xx` was never probed.
pub const BITMAP_BASES: [u16; 6] = [0x1000, 0x1100, 0x1200, 0x1300, 0x1400, 0x1500];
/// First bitmaps asked of the other units (C-12, C-13).
pub const UNIT_BITMAP_BASES: [u16; 3] = [0x1100, 0x1200, 0x1300];

/// The allow-list of the other units (C-12, C-13): start, ECU ID, `22` with the Nissan tail on
/// `11xx`–`13xx`, end. Nothing else, whatever [`is_allowed`] lets through for the engine ECU.
pub fn is_allowed_unit(payload: &[u8]) -> bool {
    is_allowed(payload)
        && matches!(
            payload,
            [0x81] | [0x1A, 0x81] | [0x22, 0x11..=0x13, _, 0x04, 0x01] | [0x82]
        )
}

/// A CID bitmap is one at `xx00`, `xx20`, … `xxE0`.
pub fn is_bitmap(cid: u16) -> bool {
    cid & 0x1F == 0
}

/// Reads a CID bitmap the way OBD PID `00`/`20` are read: four bytes, bit 7 of the first one is
/// `cid + 1`, …, the last bit says whether the next bitmap (`cid + 0x20`) exists. `None` if the
/// data is not four bytes.
pub fn bitmap_cids(cid: u16, data: &[u8]) -> Option<(Vec<u16>, bool)> {
    let bytes: [u8; 4] = data.try_into().ok()?;
    let bits = u32::from_be_bytes(bytes);
    let listed = (1..32u16)
        .filter(|n| bits & (1 << (32 - n)) != 0)
        .map(|n| cid + n)
        .collect();
    Some((listed, bits & 1 != 0))
}

/// Runs a probe (§11) on a bus whose OBD session, if any, is given up: wakes the ECM by its own
/// address (tester `FC`, then `F1`), sends the requests of `kind` once each, and ends the session.
/// `progress(done, total)` is called after each request.
pub fn probe<L: Link>(
    bus: &mut Bus<L>,
    wake: Wake,
    progress: &mut dyn FnMut(usize, usize),
) -> kline::Result<Probe> {
    probe_kind(bus, wake, Kind::Short, progress)
}

pub fn probe_kind<L: Link>(
    bus: &mut Bus<L>,
    wake: Wake,
    kind: Kind,
    progress: &mut dyn FnMut(usize, usize),
) -> kline::Result<Probe> {
    probe_with(bus, wake, kind, progress, &|| false)
}

/// [`probe_kind`] asking `stop()` before each request. It also stops by itself when the ECU stops answering ([`End::EcuSilent`]), and
/// keeps what it heard when the port fails ([`End::PortError`]); only a port failure before the
/// session is an error.
pub fn probe_with<L: Link>(
    bus: &mut Bus<L>,
    wake: Wake,
    kind: Kind,
    progress: &mut dyn FnMut(usize, usize),
    stop: &dyn Fn() -> bool,
) -> kline::Result<Probe> {
    let ecu = match kind {
        Kind::Unit(a, _) if UNITS.contains(&a) => a,
        Kind::Unit(a, _) => return Err(Error::Framing(format!("not a unit address: {a:02X}"))),
        _ => ECM,
    };
    let read_listed = match kind {
        Kind::Unit(_, full) => full,
        _ => true,
    };
    let mut out = Probe {
        ecu,
        ..Probe::default()
    };
    // An open OBD session first has to end: the ECU closes it after P3max of silence (5 s).
    if bus.session().is_some() {
        bus.close();
        bus.link_mut().sleep(SESSION_END);
    }
    for (i, &tester) in wake_testers(ecu).iter().enumerate() {
        if i > 0 && ecu != ECM {
            bus.link_mut().sleep(WAKE_RETRY);
        }
        match bus.connect_to(Address::physical(ecu, tester), wake) {
            Ok(s) => {
                out.tester = Some(tester);
                out.key_bytes = Some(s.key_bytes);
                break;
            }
            Err(e @ Error::Io(_)) => return Err(e),
            Err(Error::NoAnswer(heard)) => out.no_answer.extend(heard),
            Err(e) => out.no_answer.push(e.to_string()),
        }
    }
    if out.tester.is_none() {
        return Ok(out);
    }
    let mut list = vec![ConsultRequest::EcuId];
    match kind {
        // Since 0.20.0 no sweep: only the ECU ID and the six local identifiers that answered on the
        // FX35 (`21 00`…`21 05` with the Nissan tail, docs/DIARY.md 2026-12-02).
        Kind::Short => list.extend((0x00..=SHORT_LAST_LOCAL).map(ConsultRequest::LocalDataNissan)),
        Kind::ShortFull => {
            list.extend(
                (0x80..=0x9F)
                    .filter(|&x| x != 0x81)
                    .map(ConsultRequest::Identification),
            );
            list.extend((0x00..=0xFF).map(ConsultRequest::LocalData));
            list.extend((0x00..=0xFF).map(ConsultRequest::LocalDataNissan));
        }
        Kind::Bitmaps => list.extend(BITMAP_BASES.map(ConsultRequest::CommonDataNissan)),
        Kind::Unit(..) => list.extend(UNIT_BITMAP_BASES.map(ConsultRequest::CommonDataNissan)),
    }
    list.retain(|r| r.cid().is_none_or(|c| !RESTARTS_ECU.contains(&c)));
    let mut total = list.len() + 1;
    let mut done = 0;
    let mut silent = 0;
    let mut answered = Vec::new();
    'run: {
        let mut i = 0;
        while i < list.len() {
            let r = list[i];
            if stop() {
                out.end = End::Stopped;
                break 'run;
            }
            let Some(positive) = guarded(bus, &mut out, r, &mut silent) else {
                // The first silence or malformed answer ends the probe (since 0.20.0): the ECU may
                // have restarted. No wake-up, no retry, nothing more is sent; the request is
                // recorded as the suspect.
                if let (End::EcuSilent(_), Some(cid)) = (&out.end, r.cid()) {
                    out.restarts.push(cid);
                }
                break 'run;
            };
            i += 1;
            match r {
                ConsultRequest::CommonDataNissan(c) if positive && is_bitmap(c) => {
                    // A bitmap: the next one of its chain right after it, the CIDs it lists at the end.
                    let data = match &out.entries.last().map(|e| &e.reply) {
                        Some(Reply::Positive(d)) if d.len() > 3 => d[3..].to_vec(),
                        _ => vec![],
                    };
                    if let Some((listed, more)) = bitmap_cids(c, &data) {
                        let next = c + 0x20;
                        if more && next & 0xFF != 0 {
                            list.insert(i, ConsultRequest::CommonDataNissan(next));
                            total += 1;
                        }
                        for x in listed {
                            out.listed.push(x);
                            // Another unit outside research mode: bitmaps only; what it lists is not
                            // read before review.
                            if read_listed && !RESTARTS_ECU.contains(&x) {
                                list.push(ConsultRequest::CommonDataNissan(x));
                                total += 1;
                            }
                        }
                    }
                }
                ConsultRequest::CommonDataNissan(_) if positive => answered.push(r),
                _ => {}
            }
            done += 1;
            progress(done, total);
        }
        // Answered CIDs twice more: whether they move shows in the same report.
        total += answered.len() * 2;
        for r in answered.iter().chain(answered.iter()) {
            if stop() {
                out.end = End::Stopped;
                break 'run;
            }
            if guarded(bus, &mut out, *r, &mut silent).is_none() {
                break 'run;
            }
            done += 1;
            progress(done, total);
        }
    }
    if matches!(out.end, End::Complete | End::Stopped) {
        if let Err(e) = send(bus, &mut out, ConsultRequest::Stop) {
            out.end = End::PortError(e.to_string());
        }
    }
    if out.end == End::Complete {
        progress(total, total);
    }
    bus.close();
    Ok(out)
}

/// [`read`] that notes how the probe has to end: `None` once the port failed or the ECU gave
/// nothing to two requests in a row.
fn guarded<L: Link>(bus: &mut Bus<L>, out: &mut Probe, r: ConsultRequest, silent: &mut u32) -> Option<bool> {
    let positive = match read(bus, out, r) {
        Ok(p) => p,
        Err(e) => {
            out.end = End::PortError(e.to_string());
            return None;
        }
    };
    let last = out.entries.last()?;
    if matches!(last.reply, Reply::Silent | Reply::Failed(_)) {
        *silent += 1;
    } else {
        *silent = 0;
    }
    if *silent >= 1 {
        out.end = End::EcuSilent(last.request.clone());
        return None;
    }
    Some(positive)
}

/// One value; true if it came back.
fn read<L: Link>(bus: &mut Bus<L>, out: &mut Probe, r: ConsultRequest) -> kline::Result<bool> {
    send(bus, out, r)
}

/// One request of the probe; true if the answer was positive.
fn send<L: Link>(bus: &mut Bus<L>, out: &mut Probe, r: ConsultRequest) -> kline::Result<bool> {
    let payload = r.payload();
    let allowed = if out.ecu != ECM {
        is_allowed_unit(&payload)
    } else {
        is_allowed(&payload)
    };
    if !allowed {
        return Err(Error::Framing(format!("refused to send {payload:02X?}")));
    }
    let reply = match exchange(bus, &payload, out.ecu) {
        Ok(reply) => reply,
        Err(e @ Error::Io(_)) => return Err(e),
        Err(e) => Reply::Failed(e.to_string()),
    };
    let positive = matches!(reply, Reply::Positive(_));
    out.entries.push(Entry {
        request: payload,
        reply,
    });
    Ok(positive)
}

// ---------------------------------------------------------------------------------------------
// C-10: live data. The CIDs below answered on the FX35 ECM with the engine off (2026-12-04) and are
// read again and again with `22 hh ll 04 01`, also with the engine running. Nothing else is sent.

/// CIDs C-10 may read (`docs/protocol.md` §11.8): the ones the FX35 ECM lists itself in its bitmaps
/// `1100`/`1120`/`1140`/`1160`/`1200`/`1220` and, since C-11, `1300`/`1400`, since 0.21.0 `1500`;
/// every one answered `62` with the engine off (2026-12-04/05), none is in [`RESTARTS_ECU`]. Since 0.16.2 nothing the ECM does not
/// list itself (`1107`–`1109`, `1136`, `1137` answered but are not listed, and are no longer read).
pub const LIVE_CIDS: [u16; 105] = [
    0x1101, 0x1102, 0x1103, 0x1106, 0x110A, 0x1110, 0x1111, 0x1114, 0x1115, 0x1117, 0x1118, 0x1119, 0x111A,
    0x111B, 0x1123, 0x1124, 0x1125, 0x1126, 0x112B, 0x112D, 0x112E, 0x1135, 0x1138, 0x1139, 0x1144, 0x1145,
    0x1146, 0x1147, 0x1148, 0x1150, 0x1159, 0x115A, 0x1163, 0x1201, 0x1203, 0x1204, 0x1206, 0x1207, 0x1208,
    0x1209, 0x120B, 0x120D, 0x120E, 0x120F, 0x1210, 0x1219, 0x121A, 0x121B, 0x121C, 0x1221, 0x1222, 0x1223,
    0x122A, 0x122B, 0x1302, 0x1303, 0x1304, 0x1305, 0x1307, 0x1308, 0x1309, 0x130A, 0x130B, 0x130C, 0x130D,
    0x130E, 0x130F, 0x1310, 0x1313, 0x1401, 0x1402, 0x1403, 0x1404, 0x1405, 0x1406, 0x1407, 0x1408, 0x1409,
    0x140A, 0x140B, 0x140C, 0x140D, 0x1410, 0x1411, 0x1412, 0x1413, 0x1414, 0x1415, 0x1416, 0x1417, 0x1418,
    0x1419, 0x141A, 0x141B, 0x141C, 0x141D, 0x1502, 0x1503, 0x1504, 0x1505, 0x1506, 0x1507, 0x1508, 0x1509,
    0x150A,
];

/// C-14 (since 0.21.0): what live data may read from the transmission ECU — exactly the 83 CIDs it
/// listed in its bitmaps on the FX35 (2026-12-05, `docs/protocol.md` §11.13), each read three times
/// with the engine off without a restart.
pub const TCM_LIVE_CIDS: [u16; 83] = [
    0x1101, 0x1102, 0x1103, 0x1104, 0x1105, 0x1106, 0x1107, 0x1108, 0x1109, 0x110A, 0x110B, 0x110C, 0x110D,
    0x110E, 0x110F, 0x1110, 0x1111, 0x1112, 0x1113, 0x1114, 0x1115, 0x1116, 0x1117, 0x1118, 0x1119, 0x111A,
    0x111B, 0x111C, 0x111D, 0x111E, 0x111F, 0x1121, 0x1122, 0x1123, 0x1124, 0x1125, 0x1126, 0x1127, 0x1128,
    0x1129, 0x112A, 0x112B, 0x112C, 0x112D, 0x112E, 0x113B, 0x113C, 0x1201, 0x1202, 0x1203, 0x1204, 0x1205,
    0x1206, 0x1207, 0x122F, 0x1230, 0x1231, 0x1232, 0x1233, 0x1234, 0x1235, 0x1236, 0x1237, 0x1238, 0x1239,
    0x123A, 0x1301, 0x1302, 0x1303, 0x1304, 0x1305, 0x1306, 0x1307, 0x1308, 0x1309, 0x130A, 0x130B, 0x130D,
    0x130F, 0x1310, 0x1311, 0x1321, 0x1322,
];

/// C-14: the same for the AWD ECU, its 24 listed CIDs (2026-12-05).
pub const AWD_LIVE_CIDS: [u16; 24] = [
    0x1101, 0x1106, 0x1109, 0x110B, 0x110C, 0x110D, 0x110E, 0x110F, 0x1110, 0x1201, 0x1202, 0x1203, 0x1204,
    0x1205, 0x1206, 0x1207, 0x1208, 0x1209, 0x1301, 0x1302, 0x1303, 0x1304, 0x1305, 0x1306,
];

/// C-18 (since 0.35.0, research mode, car standing only): the 33 CIDs the ABS/VDC unit listed in
/// its bitmaps on the FX35 (2026-12-05, `docs/protocol.md` §11.13). Its lamps light while a tester
/// talks to it (BRC-40) and another Nissan suspends ABS control in data monitor mode, so the session
/// side stops reading as soon as a wheel speed is above 0.
pub const ABS_LIVE_CIDS: [u16; 33] = [
    0x1101, 0x1102, 0x1103, 0x1104, 0x1105, 0x1115, 0x1117, 0x1118, 0x111A, 0x1201, 0x1202, 0x1208, 0x1209,
    0x120B, 0x120C, 0x120D, 0x120E, 0x120F, 0x1210, 0x1301, 0x1302, 0x1303, 0x1305, 0x1306, 0x1307, 0x1308,
    0x1309, 0x130A, 0x130D, 0x130F, 0x1310, 0x1312, 0x1313,
];

/// C-18: the ABS CIDs believed to carry the four wheel speeds (1 byte, km/h): any of them above 0
/// ends ABS live data.
pub const ABS_WHEEL_CIDS: [u16; 4] = [0x1102, 0x1103, 0x1104, 0x1105];

/// The ECU live data may be read from, the ID (`1A 81`) its list was taken on, and the list.
pub fn live_list(ecu: u8) -> Option<(&'static [&'static str], &'static [u16])> {
    match ecu {
        ECM => Some((&VERIFIED_ECM_IDS, &LIVE_CIDS)),
        TCM => Some((&["CL101"], &TCM_LIVE_CIDS)),
        AWD => Some((&["CG100"], &AWD_LIVE_CIDS)),
        ABS => Some((&["CG100"], &ABS_LIVE_CIDS)),
        _ => None,
    }
}

/// An open Consult II session for live data.
pub struct Live {
    pub ecu: u8,
    pub tester: u8,
    pub key_bytes: [u8; 2],
}

/// Ends an open OBD session (silence, P3max) and wakes `ecu` by its own address: the ECM from `FC`
/// then `F1`, the TCM and AWD ECU from `FC` only. `Ok(None)`: no answer. An ECU without a live list
/// is refused before anything is sent.
pub fn open_live<L: Link>(bus: &mut Bus<L>, wake: Wake, ecu: u8) -> kline::Result<Option<Live>> {
    let Some((ids, _)) = live_list(ecu) else {
        return Err(Error::Framing(format!("no live list for ECU {ecu:02X}")));
    };
    open_verified(bus, wake, ecu, ids)
}

/// Wakes `ecu` and checks that `1A 81` names one of `ids`; otherwise `82`, close, error.
fn open_verified<L: Link>(
    bus: &mut Bus<L>,
    wake: Wake,
    ecu: u8,
    ids: &[&str],
) -> kline::Result<Option<Live>> {
    if bus.session().is_some() {
        bus.close();
        bus.link_mut().sleep(SESSION_END);
    }
    for (i, &tester) in wake_testers(ecu).iter().enumerate() {
        if i > 0 && ecu != ECM {
            bus.link_mut().sleep(WAKE_RETRY);
        }
        match bus.connect_to(Address::physical(ecu, tester), wake) {
            Ok(s) => {
                // A live list holds only for the ECU it was taken on.
                let id = match exchange(bus, &ConsultRequest::EcuId.payload(), ecu)? {
                    Reply::Positive(d) => ecu_id_text(&d),
                    _ => None,
                };
                if !id.as_deref().is_some_and(|i| ids.contains(&i)) {
                    let _ = exchange(bus, &ConsultRequest::Stop.payload(), ecu);
                    bus.close();
                    return Err(Error::Framing(format!(
                        "ECU ID {} is not one this request is verified on",
                        id.as_deref().unwrap_or("?")
                    )));
                }
                return Ok(Some(Live {
                    ecu,
                    tester,
                    key_bytes: s.key_bytes,
                }));
            }
            Err(e @ Error::Io(_)) => return Err(e),
            Err(_) => {}
        }
    }
    Ok(None)
}

/// C-16 (since 0.30.0, research mode): Nissan's own request for an ECU's fault codes, `A3` alone.
/// Captured on two Nissan engine ECUs (`E3`, count, records); never sent with anything else.
pub const READ_CODES: [u8; 1] = [0xA3];

/// C-16: the only extra request it may send.
pub fn is_allowed_codes(payload: &[u8]) -> bool {
    payload == READ_CODES
}

/// C-16: the ECUs whose codes may be read, with the ID (`1A 81`) each was seen with on the FX35.
pub fn codes_ids(ecu: u8) -> Option<&'static [&'static str]> {
    match ecu {
        ECM => Some(&VERIFIED_ECM_IDS),
        TCM => Some(&["CL101"]),
        AWD | ABS => Some(&["CG100"]),
        _ => None,
    }
}

/// What one `A3` gave.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Codes {
    pub ecu: u8,
    /// `None`: the ECU did not wake.
    pub tester: Option<u8>,
    /// The answer to `A3`, as received (the whole data for a positive one).
    pub reply: Option<Reply>,
    /// Count and records when the answer splits evenly into 2- or 3-byte records.
    pub list: Option<(u8, Vec<Vec<u8>>)>,
    pub end: End,
}

/// `E3` data after the service byte: count, then records of one size, 2 or 3 bytes (both sizes are
/// seen on Nissan units). Anything else: `None`, the bytes stay raw.
pub fn split_codes(d: &[u8]) -> Option<(u8, Vec<Vec<u8>>)> {
    let (&n, rest) = d.split_first()?;
    if n == 0 {
        return rest.is_empty().then(|| (0, Vec::new()));
    }
    let n_us = usize::from(n);
    if rest.is_empty() || rest.len() % n_us != 0 {
        return None;
    }
    let size = rest.len() / n_us;
    (2..=3)
        .contains(&size)
        .then(|| (n, rest.chunks(size).map(<[u8]>::to_vec).collect()))
}

/// SAE J2012 text of a two-byte code: `03 27` → `P0327`, `51 03` → `C1103`.
pub fn dtc_text(hi: u8, lo: u8) -> String {
    let letter = ['P', 'C', 'B', 'U'][usize::from(hi >> 6)];
    format!("{letter}{}{:X}{lo:02X}", (hi >> 4) & 3, hi & 0x0F)
}

/// C-16: wake `ecu`, check its ID, send `A3` once, `82` on a healthy answer. A silence or an
/// answer that does not fit ends it without anything more (the probe rule).
pub fn read_codes<L: Link>(bus: &mut Bus<L>, wake: Wake, ecu: u8) -> kline::Result<Codes> {
    let Some(ids) = codes_ids(ecu) else {
        return Err(Error::Framing(format!("no fault-code read for ECU {ecu:02X}")));
    };
    let mut out = Codes {
        ecu,
        tester: None,
        reply: None,
        list: None,
        end: End::Complete,
    };
    let Some(live) = open_verified(bus, wake, ecu, ids)? else {
        return Ok(out);
    };
    out.tester = Some(live.tester);
    if !is_allowed_codes(&READ_CODES) {
        return Err(Error::Framing("A3 refused by the allow-list".into()));
    }
    let reply = match exchange(bus, &READ_CODES, ecu) {
        Ok(r) => r,
        Err(e) => {
            out.end = End::PortError(e.to_string());
            bus.close();
            return Ok(out);
        }
    };
    match &reply {
        Reply::Positive(d) => {
            out.list = split_codes(&d[1..]);
            close_live(bus, &live, true);
        }
        Reply::Negative(_) => close_live(bus, &live, true),
        Reply::Silent | Reply::Failed(_) => {
            out.end = End::EcuSilent(READ_CODES.to_vec());
            bus.close();
        }
    }
    out.reply = Some(reply);
    Ok(out)
}

/// C-19 (since 0.35.0, research mode): clearing a unit's own fault codes, `14` alone — the only form
/// seen on a Nissan K-line ECU (`14` -> `54`). Never `14` with a group, never another form.
pub const CLEAR_CODES: [u8; 1] = [0x14];

/// C-19: the only clearing request it may send.
pub fn is_allowed_clear(payload: &[u8]) -> bool {
    payload == CLEAR_CODES
}

/// C-19: the units whose codes may be cleared over Consult. Not the ECM: OBD `04` clears it.
pub fn clear_ids(ecu: u8) -> Option<&'static [&'static str]> {
    match ecu {
        TCM => Some(&["CL101"]),
        AWD | ABS => Some(&["CG100"]),
        _ => None,
    }
}

/// What C-19 gave: codes before, the answer to `14`, codes after.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Cleared {
    pub ecu: u8,
    pub tester: Option<u8>,
    pub before: Option<Reply>,
    pub before_list: Option<(u8, Vec<Vec<u8>>)>,
    /// The answer to `14`; `None` when it was not sent.
    pub clear: Option<Reply>,
    pub after: Option<Reply>,
    pub after_list: Option<(u8, Vec<Vec<u8>>)>,
    pub end: End,
}

/// C-19: one session — wake, ID check, `A3`, `14` once, `A3`, `82`. `14` goes only after a healthy
/// answer to the first `A3`; the second `A3` only after a positive or negative answer to `14`. A
/// silence or an answer that does not fit ends it without anything more.
pub fn clear_codes<L: Link>(bus: &mut Bus<L>, wake: Wake, ecu: u8) -> kline::Result<Cleared> {
    let Some(ids) = clear_ids(ecu) else {
        return Err(Error::Framing(format!("no Consult clearing for ECU {ecu:02X}")));
    };
    let mut out = Cleared {
        ecu,
        tester: None,
        before: None,
        before_list: None,
        clear: None,
        after: None,
        after_list: None,
        end: End::Complete,
    };
    let Some(live) = open_verified(bus, wake, ecu, ids)? else {
        return Ok(out);
    };
    out.tester = Some(live.tester);
    // One request. `Ok` with a positive or negative answer: the session may go on. `Err`: what
    // came instead (silence, an answer that does not fit, a port error); the connection is closed.
    let step = |bus: &mut Bus<L>, payload: &[u8], out: &mut Cleared| -> Result<Reply, Reply> {
        match exchange(bus, payload, ecu) {
            Ok(r @ (Reply::Positive(_) | Reply::Negative(_))) => Ok(r),
            Ok(r) => {
                out.end = End::EcuSilent(payload.to_vec());
                bus.close();
                Err(r)
            }
            Err(e) => {
                out.end = End::PortError(e.to_string());
                bus.close();
                Err(Reply::Failed(e.to_string()))
            }
        }
    };
    let before = match step(bus, &READ_CODES, &mut out) {
        Ok(r) => r,
        Err(r) => {
            out.before = Some(r);
            return Ok(out);
        }
    };
    if let Reply::Positive(d) = &before {
        out.before_list = split_codes(&d[1..]);
    }
    out.before = Some(before);
    if !is_allowed_clear(&CLEAR_CODES) {
        return Err(Error::Framing("14 refused by the allow-list".into()));
    }
    match step(bus, &CLEAR_CODES, &mut out) {
        Ok(r) => out.clear = Some(r),
        Err(r) => {
            out.clear = Some(r);
            return Ok(out);
        }
    }
    match step(bus, &READ_CODES, &mut out) {
        Ok(after) => {
            if let Reply::Positive(d) = &after {
                out.after_list = split_codes(&d[1..]);
            }
            out.after = Some(after);
        }
        Err(r) => {
            out.after = Some(r);
            return Ok(out);
        }
    }
    close_live(bus, &live, true);
    Ok(out)
}

/// The printable characters after `5A` in an answer to `1A 81`.
fn ecu_id_text(d: &[u8]) -> Option<String> {
    let s: String = d
        .get(1..)?
        .iter()
        .filter(|b| b.is_ascii_graphic())
        .map(|&b| b as char)
        .collect();
    (!s.is_empty()).then_some(s)
}

/// One value: `22 hh ll 04 01`, only for a CID of the session ECU's live list ([`live_list`]), and
/// for the other units only what their own allow-list passes. Returns the data after `62 hh ll`.
pub fn read_live<L: Link>(bus: &mut Bus<L>, live: &Live, cid: u16) -> kline::Result<Reply> {
    let Some((_, list)) = live_list(live.ecu) else {
        return Err(Error::Framing(format!("no live list for ECU {:02X}", live.ecu)));
    };
    if !list.contains(&cid) {
        return Err(Error::Framing(format!(
            "CID {cid:04X} is not on the live list of ECU {:02X}",
            live.ecu
        )));
    }
    let payload = ConsultRequest::CommonDataNissan(cid).payload();
    let allowed = if live.ecu == ECM {
        is_allowed(&payload)
    } else {
        is_allowed_unit(&payload)
    };
    if !allowed {
        return Err(Error::Framing(format!("refused to send {payload:02X?}")));
    }
    Ok(match exchange(bus, &payload, live.ecu)? {
        Reply::Positive(d) if d.len() >= 3 && d[1..3] == payload[1..3] => Reply::Positive(d[3..].to_vec()),
        Reply::Positive(d) => Reply::Failed(format!("answer for another CID: {d:02X?}")),
        other => other,
    })
}

/// Ends live data. `82` only on a healthy session; after an error nothing more is sent.
pub fn close_live<L: Link>(bus: &mut Bus<L>, live: &Live, healthy: bool) {
    if healthy {
        let _ = exchange(bus, &ConsultRequest::Stop.payload(), live.ecu);
    }
    bus.close();
}

/// One request to `ecu`, no retry (since 0.20.0): a garbled or silent exchange is reported, not
/// repeated. Only an answer from `ecu` that matches the request counts: the positive service
/// (request + 40), and for `21`/`22` the echoed identifier; a refusal must name the request's
/// service. Anything else is `Failed`.
fn exchange<L: Link>(bus: &mut Bus<L>, payload: &[u8], ecu: u8) -> kline::Result<Reply> {
    let messages = match bus.request_sized(payload, &|_| None, Some(1)) {
        Ok(m) => m,
        Err(e @ Error::Io(_)) => return Err(e),
        Err(e) => return Ok(Reply::Failed(e.to_string())),
    };
    let Some(m) = messages.into_iter().next() else {
        return Ok(Reply::Silent);
    };
    if m.source.is_some_and(|s| s != ecu) {
        return Ok(Reply::Failed(format!(
            "answer from {:02X?}, not {ecu:02X}",
            m.source
        )));
    }
    Ok(check(payload, m.data))
}

/// Does `data` answer `payload`? See [`exchange`].
pub fn check(payload: &[u8], data: Vec<u8>) -> Reply {
    let sid = payload[0];
    match data.as_slice() {
        [0x7F, s, code] if *s == sid => Reply::Negative(*code),
        [0x7F, ..] => Reply::Failed(format!("refusal that does not match: {data:02X?}")),
        [first, rest @ ..] if *first == sid.wrapping_add(0x40) => {
            let echoed = match payload {
                [0x22, hi, lo, ..] => rest.len() > 2 && rest[..2] == [*hi, *lo],
                [0x21, id, ..] => rest.first() == Some(id),
                [0x1A, 0x81] => true,
                [0x82] => rest.is_empty(),
                _ => true,
            };
            if echoed {
                Reply::Positive(data)
            } else {
                Reply::Failed(format!("answer for another request: {data:02X?}"))
            }
        }
        _ => Reply::Failed(format!("not an answer to {payload:02X?}: {data:02X?}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn live_cids_are_allowed_and_none_restarts_the_ecu() {
        for c in LIVE_CIDS {
            assert!(!RESTARTS_ECU.contains(&c));
            assert!(is_allowed(&ConsultRequest::CommonDataNissan(c).payload()));
        }
    }

    #[test]
    fn bitmaps_read_as_on_the_fx35() {
        // 2026-12-04 evening: `1300` -> `7B FF 20 00`, `1100` -> `E4 41 9B E1`.
        let (l, more) = bitmap_cids(0x1300, &[0x7B, 0xFF, 0x20, 0x00]).expect("bitmap");
        let want: Vec<u16> = [0x1302, 0x1303, 0x1304, 0x1305]
            .into_iter()
            .chain(0x1307..=0x1310)
            .chain([0x1313])
            .collect();
        assert_eq!(l, want);
        assert!(!more);
        let (l, more) = bitmap_cids(0x1100, &[0xE4, 0x41, 0x9B, 0xE1]).expect("bitmap");
        assert_eq!(l[..4], [0x1101, 0x1102, 0x1103, 0x1106]);
        assert!(more, "1120 follows");
        assert!(bitmap_cids(0x1100, &[0x00, 0x00, 0x00]).is_none());
        assert!(is_bitmap(0x1220) && !is_bitmap(0x1221));
    }

    #[test]
    fn live_cids_are_only_what_the_ecm_lists() {
        assert_eq!(LIVE_CIDS.len(), 105);
        for c in [0x1107, 0x1108, 0x1109, 0x1136, 0x1137] {
            assert!(!LIVE_CIDS.contains(&c), "{c:04X}");
        }
    }

    #[test]
    fn live_cids_include_the_1300_and_1400_lists() {
        for c in [0x1302, 0x1313, 0x1401, 0x140D, 0x1410, 0x141D] {
            assert!(LIVE_CIDS.contains(&c), "{c:04X}");
        }
        for c in [0x1301, 0x1306, 0x1311, 0x140E, 0x140F, 0x1420] {
            assert!(!LIVE_CIDS.contains(&c), "{c:04X}");
        }
    }

    #[test]
    fn a3_is_the_only_code_request_and_no_other_list_lets_it_through() {
        assert!(is_allowed_codes(&[0xA3]));
        for p in [
            &[0xA3, 0x00][..],
            &[0x14],
            &[0x14, 0xFF, 0x00],
            &[0x17],
            &[0x18, 0x00],
            &[0x13],
            &[0x04],
        ] {
            assert!(!is_allowed_codes(p), "{p:02X?}");
        }
        assert!(!is_allowed(&[0xA3]) && !is_allowed_unit(&[0xA3]));
        assert!(codes_ids(0x30).is_none());
    }

    #[test]
    fn code_records_split_only_when_they_fit() {
        assert_eq!(split_codes(&[0x00]), Some((0, vec![])));
        assert_eq!(
            split_codes(&[0x01, 0x05, 0x07, 0xF5]),
            Some((1, vec![vec![0x05, 0x07, 0xF5]]))
        );
        assert_eq!(
            split_codes(&[0x03, 0xA0, 0x83, 0xA0, 0x82, 0xA0, 0x81]).map(|(n, r)| (n, r.len())),
            Some((3, 3))
        );
        assert_eq!(split_codes(&[0x02, 0x01, 0x02, 0x03]), None);
        assert_eq!(split_codes(&[0x00, 0x01]), None);
        assert_eq!(split_codes(&[]), None);
        assert_eq!(dtc_text(0x03, 0x27), "P0327");
        assert_eq!(dtc_text(0x51, 0x03), "C1103");
        assert_eq!(dtc_text(0xD0, 0x00), "U1000");
        assert_eq!(dtc_text(0x17, 0x10), "P1710");
    }

    #[test]
    fn clearing_is_14_alone_and_never_for_the_ecm() {
        assert!(is_allowed_clear(&[0x14]));
        assert!(!is_allowed_clear(&[0x14, 0xFF, 0x00]));
        assert!(!is_allowed_clear(&[0x04]));
        assert!(clear_ids(ECM).is_none());
        assert!(clear_ids(TCM).is_some() && clear_ids(AWD).is_some() && clear_ids(ABS).is_some());
    }

    #[test]
    fn unit_live_lists_are_what_they_listed_and_pass_their_allow_list() {
        assert!(live_list(0x30).is_none());
        for (ecu, n) in [(TCM, 83), (AWD, 24), (ABS, 33)] {
            let (_, list) = live_list(ecu).expect("list");
            assert_eq!(list.len(), n);
            for &c in list {
                assert!(!is_bitmap(c), "{c:04X}");
                assert!(
                    is_allowed_unit(&ConsultRequest::CommonDataNissan(c).payload()),
                    "{c:04X}"
                );
            }
        }
    }

    #[test]
    fn live_cids_include_the_1500_list_and_nothing_past_it() {
        for c in 0x1502..=0x150A {
            assert!(LIVE_CIDS.contains(&c), "{c:04X}");
        }
        for c in [0x1500, 0x1501, 0x150B, 0x1520, 0x1600] {
            assert!(!LIVE_CIDS.contains(&c), "{c:04X}");
        }
    }

    #[test]
    fn the_units_get_only_their_own_list() {
        for ok in [
            &[0x81][..],
            &[0x1A, 0x81],
            &[0x22, 0x11, 0x00, 0x04, 0x01],
            &[0x22, 0x13, 0x0D, 0x04, 0x01],
            &[0x82],
        ] {
            assert!(is_allowed_unit(ok), "{ok:02X?}");
        }
        for no in [
            &[0x1A, 0x80][..],
            &[0x21, 0x01],
            &[0x21, 0x81, 0x04, 0x01],
            &[0x22, 0x14, 0x00, 0x04, 0x01],
            &[0x22, 0x15, 0x00, 0x04, 0x01],
            &[0x22, 0x10, 0x00, 0x04, 0x01],
            &[0xAC, 0x81, 0x02, 0x11, 0x03],
            &[0x30, 0x00],
            &[0x14, 0xFF, 0x00],
        ] {
            assert!(!is_allowed_unit(no), "{no:02X?}");
        }
    }

    #[test]
    fn cids_that_restart_the_ecu_are_never_sent() {
        for c in RESTARTS_ECU {
            assert!(!is_allowed(&ConsultRequest::CommonDataNissan(c).payload()));
        }
    }

    #[test]
    fn only_the_probe_is_allowed() {
        for ok in [
            &[0x81][..],
            &[0x1A, 0x81],
            &[0x1A, 0x9F],
            &[0x21, 0x00],
            &[0x21, 0xFF],
            &[0x21, 0x81, 0x04, 0x01],
            &[0x22, 0x11, 0x01, 0x04, 0x01],
            &[0x22, 0x15, 0xFF, 0x04, 0x01],
            &[0x82],
        ] {
            assert!(is_allowed(ok), "{ok:02X?}");
        }
        for no in [
            &[0x10, 0x81][..],   // session change
            &[0x11, 0x01],       // ECU reset
            &[0x14, 0xFF, 0x00], // clear codes
            &[0x1A, 0x7F],
            &[0x1A, 0xA0],
            &[0x22, 0x0F, 0xFF],
            &[0x22, 0x10, 0x00], // the short form of C-7, taken out in C-11
            &[0x22, 0x15, 0xFF],
            &[0xAC, 0x81, 0x02, 0x11, 0x01], // definitions of C-8, taken out in C-11
            &[0xAC, 0x81, 0x02, 0x15, 0xFF],
            &[0xAC, 0x81, 0x83, 0x00, 0x00, 0x00, 0x00],
            &[0xAC, 0x81, 0x02, 0x11, 0x01, 0x02, 0x11, 0x02],
            &[0xAC, 0x82, 0x02, 0x11, 0x01],
            &[0xAC, 0x81, 0x02, 0x16, 0x00],
            &[0x22, 0x12, 0xAF, 0x04, 0x01], // restarts the ECU
            &[0x22, 0x12, 0xBF],
            &[0xAC, 0x81, 0x02, 0x12, 0xDF],
            &[0xAC, 0x81],
            &[0x22, 0x16, 0x00],
            &[0x22, 0x11],
            &[0x22, 0x11, 0x01, 0x00],
            &[0x22, 0x11, 0x01, 0x04],
            &[0x22, 0x11, 0x01, 0x04, 0x02],
            &[0x22, 0x16, 0x00, 0x04, 0x01],
            &[0x22, 0x11, 0x01, 0x04, 0x01, 0x00],
            &[0x21, 0x81, 0x04],
            &[0x21, 0x81, 0x04, 0x02],
            &[0x21, 0x81, 0x00, 0x00, 0x00],
            &[0x21],
            &[0x23, 0x00, 0x00, 0x00, 0x10], // memory by address
            &[0x27, 0x01],                   // security access
            &[0x2C, 0x81],                   // define identifier
            &[0xAC, 0x81],                   // Nissan define identifier
            &[0x2E, 0x00],
            &[0x30, 0x00], // actuator control
            &[0x31, 0x00], // routine
            &[0x34, 0x00], // programming
            &[0x3B, 0x00], // write
            &[0x04],       // OBD clear: not through Consult
        ] {
            assert!(!is_allowed(no), "{no:02X?}");
        }
    }
}
