//! Nissan Consult II on the engine ECU: the read-only probe of `docs/protocol.md` §11.
//!
//! Consult II runs over the same K-line as OBD-II, as KWP2000 addressed to one ECU. Which local
//! identifiers the FX35 ECM has, and what is in them, is not known yet: the probe asks each once
//! and records every answer. Nothing here gives a byte a meaning.
//!
//! The requests are values of [`ConsultRequest`]; [`is_allowed`] is the allow-list approved for
//! the probe (C-1…C-9). The one request that leaves something behind is `AC` (C-8): a definition
//! of identifier `81` in RAM, gone with the session. Everything that changes the ECU — session
//! change, reset, clearing codes, security access, reads by memory address, writes, actuator
//! control, routines, programming — has no variant here.

use std::fmt::Write as _;
use std::time::Duration;

use kline::frame::Address;
use kline::{Bus, Error, Link, Wake};

/// Physical address of the engine ECU (ECM) [NISPROG].
pub const ECM: u8 = 0x10;
/// Tester address Nissan tools use [NISPROG].
pub const TESTER: u8 = 0xFC;
/// The OBD tester address, tried second (our choice, §11 C-1).
pub const TESTER_OBD: u8 = 0xF1;
/// Silence that ends an open session: P3max (5 s, ISO 14230-2 / ISO 9141-2) and a margin.
pub const SESSION_END: Duration = Duration::from_millis(5500);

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
    /// `22 hh ll`: one common identifier, `1000`…`15FF` (C-7) [RRFORUM].
    CommonData(u16),
    /// `22 hh ll 04 01`: the same with the tail Nissan tools send (C-9) [PCCAR].
    CommonDataNissan(u16),
    /// `AC 81 02 hh ll`: put one common identifier into identifier `81` (C-8) [RRFORUM][PCCAR].
    /// The ECU keeps this in RAM; nothing is written to its memory.
    Define(u16),
    /// `21 81 04 01`: read identifier `81` after [`ConsultRequest::Define`] (C-8).
    ReadDefined,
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
            ConsultRequest::CommonData(x) => vec![0x22, (x >> 8) as u8, x as u8],
            ConsultRequest::CommonDataNissan(x) => vec![0x22, (x >> 8) as u8, x as u8, 0x04, 0x01],
            ConsultRequest::Define(x) => vec![0xAC, 0x81, 0x02, (x >> 8) as u8, x as u8],
            ConsultRequest::ReadDefined => vec![0x21, 0x81, 0x04, 0x01],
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

/// Most ECU restarts one probe goes on after (each one: wait, wake the ECU again, skip that CID).
pub const MAX_RESTARTS: usize = 5;
/// After a restart: the ECU boots (the fuel pump primes) before it answers a wake-up again.
pub const RESTART_WAIT: Duration = Duration::from_millis(3000);

impl ConsultRequest {
    /// The common identifier this request is about, if any.
    pub fn cid(&self) -> Option<u16> {
        match *self {
            ConsultRequest::CommonData(x)
            | ConsultRequest::CommonDataNissan(x)
            | ConsultRequest::Define(x) => Some(x),
            _ => None,
        }
    }
}

/// Is this payload on the Consult II allow-list (§11.1)? StartCommunication (`81`) belongs to the
/// wake-up and is allowed too. CIDs known to restart the ECU are refused in every form.
pub fn is_allowed(payload: &[u8]) -> bool {
    let cid = match *payload {
        [0x22, hi, lo, ..] | [0xAC, 0x81, 0x02, hi, lo] => Some(u16::from(hi) << 8 | u16::from(lo)),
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
            | [0x22, 0x10..=0x15, _]
            | [0x22, 0x10..=0x15, _, 0x04, 0x01]
            | [0xAC, 0x81, 0x02, 0x10..=0x15, _]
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
    /// The last common identifier requested (C-7, C-8), to go on from the next one.
    pub fn last_cid(&self) -> Option<u16> {
        self.entries.iter().rev().find_map(|e| match e.request[..] {
            [0x22, hi, lo] | [0x22, hi, lo, 0x04, 0x01] | [0xAC, 0x81, 0x02, hi, lo] => {
                Some(u16::from(hi) << 8 | u16::from(lo))
            }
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

    /// Common identifiers that gave a positive answer (each once).
    pub fn cids(&self) -> Vec<u16> {
        let mut out: Vec<u16> = self
            .entries
            .iter()
            .filter_map(|e| match (&e.request[..], &e.reply) {
                (
                    [0x22, hi, lo] | [0x22, hi, lo, 0x04, 0x01] | [0xAC, 0x81, 0x02, hi, lo],
                    Reply::Positive(_),
                ) => Some(u16::from(*hi) << 8 | u16::from(*lo)),
                _ => None,
            })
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
                    "session: ECU {ECM:02X}, tester {t:02X}, key bytes {}",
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
        for c in &self.restarts {
            let _ = writeln!(
                s,
                "the ECU restarted after CID {c:04X} (no answer, woken again); that CID was skipped"
            );
        }
        let _ = match &self.end {
            End::Complete => writeln!(s, "end: complete"),
            End::Stopped => writeln!(s, "end: stopped from the program"),
            End::EcuSilent(r) => writeln!(
                s,
                "end: the ECU stopped answering after {} (two requests in a row); it may have restarted",
                hex(r)
            ),
            End::PortError(e) => writeln!(s, "end: port error: {e}"),
        };
        s
    }
}

/// Which probe to run.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// C-1…C-6: identification and every local identifier, about a minute and a half.
    Short,
    /// C-7: common identifiers `1000`…`15FF`, three to four minutes. The ones that answer are
    /// read twice more, so values that move show it in one report.
    Cids,
    /// C-8: the same identifiers through `AC 81 02 hh ll` + `21 81 04 01`, six to eight minutes.
    Define,
    /// C-9: the same identifiers as `22 hh ll 04 01`, three to four minutes.
    CidsNissan,
}

/// Common identifiers of C-7.
pub const CIDS: std::ops::RangeInclusive<u16> = 0x1000..=0x15FF;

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
    probe_with(bus, wake, kind, *CIDS.start(), progress, &|| false)
}

/// [`probe_kind`] starting the common identifiers at `from` (C-7, C-8), and asking `stop()` before
/// each request. It also stops by itself when the ECU stops answering ([`End::EcuSilent`]), and
/// keeps what it heard when the port fails ([`End::PortError`]); only a port failure before the
/// session is an error.
pub fn probe_with<L: Link>(
    bus: &mut Bus<L>,
    wake: Wake,
    kind: Kind,
    from: u16,
    progress: &mut dyn FnMut(usize, usize),
    stop: &dyn Fn() -> bool,
) -> kline::Result<Probe> {
    let cids = from.clamp(*CIDS.start(), *CIDS.end())..=*CIDS.end();
    let mut out = Probe::default();
    // An open OBD session first has to end: the ECU closes it after P3max of silence (5 s).
    if bus.session().is_some() {
        bus.close();
        bus.link_mut().sleep(SESSION_END);
    }
    for tester in [TESTER, TESTER_OBD] {
        match bus.connect_to(Address::physical(ECM, tester), wake) {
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
        Kind::Short => {
            list.extend(
                (0x80..=0x9F)
                    .filter(|&x| x != 0x81)
                    .map(ConsultRequest::Identification),
            );
            list.extend((0x00..=0xFF).map(ConsultRequest::LocalData));
            list.extend((0x00..=0xFF).map(ConsultRequest::LocalDataNissan));
        }
        Kind::Cids => list.extend(cids.map(ConsultRequest::CommonData)),
        Kind::Define => list.extend(cids.map(ConsultRequest::Define)),
        Kind::CidsNissan => list.extend(cids.map(ConsultRequest::CommonDataNissan)),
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
                // Two requests without an answer: the first one restarted the ECU (the second
                // only met it booting). Skip the first, wake the ECU again, ask the second again.
                let crashed = i.checked_sub(1).and_then(|k| list[k].cid());
                match (&out.end, crashed, out.tester) {
                    (End::EcuSilent(_), Some(cid), Some(tester)) if out.restarts.len() < MAX_RESTARTS => {
                        out.restarts.push(cid);
                        bus.close();
                        bus.link_mut().sleep(RESTART_WAIT);
                        match bus.connect_to(Address::physical(ECM, tester), wake) {
                            Ok(_) => {
                                out.end = End::Complete;
                                silent = 0;
                                continue;
                            }
                            Err(e @ Error::Io(_)) => out.end = End::PortError(e.to_string()),
                            Err(_) => {}
                        }
                    }
                    _ => {}
                }
                break 'run;
            };
            i += 1;
            if positive
                && matches!(
                    r,
                    ConsultRequest::CommonData(_)
                        | ConsultRequest::CommonDataNissan(_)
                        | ConsultRequest::Define(_)
                )
            {
                answered.push(r);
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
    if *silent >= 2 {
        out.end = End::EcuSilent(last.request.clone());
        return None;
    }
    Some(positive)
}

/// One value: the request itself, or for C-8 the definition and, if the ECU took it, the read of
/// identifier `81`. True if the value came back.
fn read<L: Link>(bus: &mut Bus<L>, out: &mut Probe, r: ConsultRequest) -> kline::Result<bool> {
    let positive = send(bus, out, r)?;
    if positive && matches!(r, ConsultRequest::Define(_)) {
        return send(bus, out, ConsultRequest::ReadDefined);
    }
    Ok(positive)
}

/// One request of the probe; true if the answer was positive.
fn send<L: Link>(bus: &mut Bus<L>, out: &mut Probe, r: ConsultRequest) -> kline::Result<bool> {
    let payload = r.payload();
    if !is_allowed(&payload) {
        return Err(Error::Framing(format!("refused to send {payload:02X?}")));
    }
    let reply = match exchange(bus, &payload) {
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
/// `1100`/`1120`/`1140`/`1160`/`1200`/`1220`, and a few more; every one answered `62` with the engine
/// off (2026-12-04), none is in [`RESTARTS_ECU`].
pub const LIVE_CIDS: [u16; 59] = [
    0x1101, 0x1102, 0x1103, 0x1106, 0x1107, 0x1108, 0x1109, 0x110A, 0x1110, 0x1111, 0x1114, 0x1115, 0x1117,
    0x1118, 0x1119, 0x111A, 0x111B, 0x1123, 0x1124, 0x1125, 0x1126, 0x112B, 0x112D, 0x112E, 0x1135, 0x1136,
    0x1137, 0x1138, 0x1139, 0x1144, 0x1145, 0x1146, 0x1147, 0x1148, 0x1150, 0x1159, 0x115A, 0x1163, 0x1201,
    0x1203, 0x1204, 0x1206, 0x1207, 0x1208, 0x1209, 0x120B, 0x120D, 0x120E, 0x120F, 0x1210, 0x1219, 0x121A,
    0x121B, 0x121C, 0x1221, 0x1222, 0x1223, 0x122A, 0x122B,
];

/// An open Consult II session for live data.
pub struct Live {
    pub tester: u8,
    pub key_bytes: [u8; 2],
}

/// Ends an open OBD session (silence, P3max) and wakes the ECM by its own address, tester `FC`
/// then `F1`. `Ok(None)`: it does not answer either.
pub fn open_live<L: Link>(bus: &mut Bus<L>, wake: Wake) -> kline::Result<Option<Live>> {
    if bus.session().is_some() {
        bus.close();
        bus.link_mut().sleep(SESSION_END);
    }
    for tester in [TESTER, TESTER_OBD] {
        match bus.connect_to(Address::physical(ECM, tester), wake) {
            Ok(s) => {
                return Ok(Some(Live {
                    tester,
                    key_bytes: s.key_bytes,
                }))
            }
            Err(e @ Error::Io(_)) => return Err(e),
            Err(_) => {}
        }
    }
    Ok(None)
}

/// One value: `22 hh ll 04 01`, only for a CID of [`LIVE_CIDS`]. Returns the data after `62 hh ll`.
pub fn read_live<L: Link>(bus: &mut Bus<L>, cid: u16) -> kline::Result<Reply> {
    if !LIVE_CIDS.contains(&cid) {
        return Err(Error::Framing(format!("CID {cid:04X} is not on the C-10 list")));
    }
    let payload = ConsultRequest::CommonDataNissan(cid).payload();
    if !is_allowed(&payload) {
        return Err(Error::Framing(format!("refused to send {payload:02X?}")));
    }
    Ok(match exchange(bus, &payload)? {
        Reply::Positive(d) if d.len() >= 3 && d[1..3] == payload[1..3] => Reply::Positive(d[3..].to_vec()),
        Reply::Positive(d) => Reply::Failed(format!("answer for another CID: {d:02X?}")),
        other => other,
    })
}

/// Ends the session (`82`) and forgets it.
pub fn close_live<L: Link>(bus: &mut Bus<L>) {
    let _ = exchange(bus, &ConsultRequest::Stop.payload());
    bus.close();
}

/// One request to the ECM; a garbled exchange is repeated once (every request here only reads).
fn exchange<L: Link>(bus: &mut Bus<L>, payload: &[u8]) -> kline::Result<Reply> {
    let messages = match bus.request_sized(payload, &|_| None, Some(1)) {
        Ok(m) => m,
        Err(Error::Checksum { .. } | Error::Framing(_) | Error::Timeout(_) | Error::Echo { .. }) => {
            bus.settle()?;
            bus.request_sized(payload, &|_| None, Some(1))?
        }
        Err(e) => return Err(e),
    };
    Ok(match messages.into_iter().next() {
        None => Reply::Silent,
        Some(m) => match m.data.as_slice() {
            [0x7F, _, code, ..] => Reply::Negative(*code),
            _ => Reply::Positive(m.data),
        },
    })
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
    fn cids_that_restart_the_ecu_are_never_sent() {
        for c in RESTARTS_ECU {
            assert!(!is_allowed(&ConsultRequest::CommonDataNissan(c).payload()));
            assert!(!is_allowed(&ConsultRequest::Define(c).payload()));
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
            &[0x22, 0x10, 0x00],
            &[0x22, 0x15, 0xFF],
            &[0x22, 0x11, 0x01, 0x04, 0x01],
            &[0x22, 0x15, 0xFF, 0x04, 0x01],
            &[0xAC, 0x81, 0x02, 0x11, 0x01],
            &[0xAC, 0x81, 0x02, 0x15, 0xFF],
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
