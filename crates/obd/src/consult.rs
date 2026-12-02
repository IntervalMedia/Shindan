//! Nissan Consult II on the engine ECU: the read-only probe of `docs/protocol.md` §11.
//!
//! Consult II runs over the same K-line as OBD-II, as KWP2000 addressed to one ECU. Which local
//! identifiers the FX35 ECM has, and what is in them, is not known yet: the probe asks each once
//! and records every answer. Nothing here gives a byte a meaning.
//!
//! The requests are values of [`ConsultRequest`]; [`is_allowed`] is the allow-list approved for
//! the probe (C-1…C-5). Everything that changes the ECU — session change, reset, clearing codes,
//! security access, defining identifiers, writes, actuator control, routines, programming — has no
//! variant here.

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
            ConsultRequest::Stop => vec![0x82],
        }
    }
}

/// Is this payload on the Consult II allow-list (§11.1)? StartCommunication (`81`) belongs to the
/// wake-up and is allowed too.
pub fn is_allowed(payload: &[u8]) -> bool {
    matches!(
        payload,
        [0x81] | [0x1A, 0x80..=0x9F] | [0x21, _] | [0x21, _, 0x04, 0x01] | [0x82]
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
}

impl Probe {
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

    /// The report file: one line per request, bytes in hex.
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
        for e in &self.entries {
            let reply = match &e.reply {
                Reply::Positive(d) => hex(d),
                Reply::Negative(c) => format!("7F {:02X} {c:02X} (refused)", e.request[0]),
                Reply::Silent => "no answer".into(),
                Reply::Failed(why) => format!("failed: {why}"),
            };
            let _ = writeln!(s, "{} -> {reply}", hex(&e.request));
        }
        s
    }
}

/// Runs the probe (§11.1) on a bus whose OBD session, if any, is given up: wakes the ECM by its
/// own address (tester `FC`, then `F1`), reads the identification and every local identifier once,
/// and ends the session. `progress(done, total)` is called after each request.
pub fn probe<L: Link>(
    bus: &mut Bus<L>,
    wake: Wake,
    progress: &mut dyn FnMut(usize, usize),
) -> kline::Result<Probe> {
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
    list.extend(
        (0x80..=0x9F)
            .filter(|&x| x != 0x81)
            .map(ConsultRequest::Identification),
    );
    list.extend((0x00..=0xFF).map(ConsultRequest::LocalData));
    list.extend((0x00..=0xFF).map(ConsultRequest::LocalDataNissan));
    list.push(ConsultRequest::Stop);
    let total = list.len();
    for (i, r) in list.into_iter().enumerate() {
        let payload = r.payload();
        if !is_allowed(&payload) {
            return Err(Error::Framing(format!("refused to send {payload:02X?}")));
        }
        let reply = match exchange(bus, &payload) {
            Ok(reply) => reply,
            Err(e @ Error::Io(_)) => return Err(e),
            Err(e) => Reply::Failed(e.to_string()),
        };
        out.entries.push(Entry {
            request: payload,
            reply,
        });
        progress(i + 1, total);
    }
    bus.close();
    Ok(out)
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
    fn only_the_probe_is_allowed() {
        for ok in [
            &[0x81][..],
            &[0x1A, 0x81],
            &[0x1A, 0x9F],
            &[0x21, 0x00],
            &[0x21, 0xFF],
            &[0x21, 0x81, 0x04, 0x01],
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
