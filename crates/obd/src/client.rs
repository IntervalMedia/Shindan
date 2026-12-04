//! Read-only SAE J1979 client on top of the K-line bus. Rules O-1…O-5: `docs/protocol.md` §5.

use std::collections::{BTreeMap, BTreeSet};

use kline::{Bus, Error, Link, Protocol, Result, Session, Timing, Wake};

use crate::dtc::{parse_pairs, Dtc};
use crate::pids::{self, O2Layout, Readiness};
use crate::request::{is_allowed, mode, Request};

/// ECU address as the answer header gives it (`None`: ISO 14230 header without addresses).
pub type Ecu = Option<u8>;

/// One ECU's answer to a request: data after the service byte (and the PID, where there is one).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Answer {
    pub ecu: Ecu,
    pub data: Vec<u8>,
}

/// What one ECU said to the clear-codes request (mode 04).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Cleared {
    /// `44`: codes, freeze frames, test results and monitor readiness are cleared.
    Yes,
    /// `7F 04 code`: refused, e.g. `22` conditions not correct (SAE J1979; the manual asks for
    /// ignition on with the engine stopped, EC-80).
    Refused(u8),
}

/// Freeze frame 0: the code that stored it and the values at that moment.
#[derive(Debug, Clone, PartialEq)]
pub struct FreezeFrame {
    pub ecu: Ecu,
    pub dtc: Option<Dtc>,
    /// PID → data bytes, as in mode 01.
    pub values: BTreeMap<u8, Vec<u8>>,
}

/// One mode 06 result in the ISO 9141-2 / ISO 14230-4 form of SAE J1979: `46 tid cid` + the test
/// value and the test limit, two bytes each (O-8). Bit 7 of the CID set: the limit is a minimum.
/// How to scale the values is up to the manufacturer; value and limit share it, so they compare.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TestResult {
    pub ecu: Ecu,
    pub tid: u8,
    pub cid: u8,
    pub value: u16,
    pub limit: u16,
}

impl TestResult {
    pub fn limit_is_min(&self) -> bool {
        self.cid & 0x80 != 0
    }

    /// The value is on the right side of the limit.
    pub fn within(&self) -> bool {
        if self.limit_is_min() {
            self.value >= self.limit
        } else {
            self.value <= self.limit
        }
    }
}

/// Mode 06 of every ECU that answered: the supported test IDs and every result.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TestResults {
    pub supported: BTreeMap<Ecu, BTreeSet<u8>>,
    pub results: Vec<TestResult>,
}

pub struct Client<L: Link> {
    bus: Bus<L>,
    /// How many ECUs answered `01 00`: a single-message request is complete once they all have
    /// answered (K-12).
    ecus: Option<usize>,
    /// Each ECU's answer to `01 00` at connection: after a lost link, the ECU that answers must
    /// list the same PIDs to be taken for the same one (K-13).
    first_bitmap: BTreeMap<Ecu, Vec<u8>>,
}

impl<L: Link> Client<L> {
    /// Wakes the ECU and opens a session (protocols tried in `order`).
    pub fn connect(link: L, order: &[Protocol], wake: Wake, timing: Timing) -> Result<(Self, Session)> {
        let mut bus = Bus::with_timing(link, timing);
        let session = bus.connect(order, wake)?;
        Ok((
            Client {
                bus,
                ecus: None,
                first_bitmap: BTreeMap::new(),
            },
            session,
        ))
    }

    pub fn session(&self) -> Option<&Session> {
        self.bus.session()
    }

    pub fn bus(&self) -> &Bus<L> {
        &self.bus
    }

    /// Wakes the ECU again after the link was lost, with the protocol and wake-up that worked.
    /// Accepted only if the key bytes are the same as before and `ecu` answers `01 00`: a
    /// different ECU on the line is not the one being recorded (K-13).
    pub fn reconnect(
        &mut self,
        protocol: Protocol,
        wake: Wake,
        key_bytes: [u8; 2],
        ecu: Ecu,
    ) -> Result<Session> {
        let session = self.bus.connect(&[protocol], wake)?;
        if session.key_bytes != key_bytes {
            self.bus.close();
            return Err(Error::KeyBytes(session.key_bytes[0], session.key_bytes[1]));
        }
        let answers = self.send(Request::CurrentData { pid: 0x00 })?;
        let same = answers
            .iter()
            .any(|a| a.ecu == ecu && self.first_bitmap.get(&ecu).is_none_or(|b| *b == a.data));
        if !same {
            self.bus.close();
            return Err(Error::Silent("a different ECU answered"));
        }
        Ok(session)
    }

    /// The bus itself, for the Consult II probe ([`crate::consult::probe`]); the OBD session is
    /// lost and has to be opened again with [`Client::reconnect`].
    pub fn bus_mut(&mut self) -> &mut Bus<L> {
        &mut self.bus
    }

    pub fn link_mut(&mut self) -> &mut L {
        self.bus.link_mut()
    }

    pub fn into_link(self) -> L {
        self.bus.into_link()
    }

    /// Sends a read-only request; returns the positive answers (service byte + `40`), one per ECU
    /// message. A garbled exchange is repeated once (O-2): every request here only reads.
    pub fn send(&mut self, request: Request) -> Result<Vec<Answer>> {
        let payload = request.payload();
        // Clearing goes only through `clear_codes`: never with the retry below (O-6).
        if request == Request::ClearCodes {
            return Err(Error::Framing("clear codes only through clear_codes".into()));
        }
        // Last guard; `Request` cannot express anything else (O-1).
        if !is_allowed(&payload) {
            return Err(Error::Framing(format!("refused to send {payload:02X?}")));
        }
        let size = pids::answer_len;
        // One message per ECU for current data and freeze frames; codes and vehicle information
        // may take several, so those always wait for the line to go quiet.
        let expect = match request {
            Request::CurrentData { .. } | Request::FreezeFrame { .. } => self.ecus,
            _ => None,
        };
        let messages = match self.bus.request_sized(&payload, &size, expect) {
            Ok(m) => m,
            Err(Error::Checksum { .. } | Error::Framing(_) | Error::Timeout(_) | Error::Echo { .. }) => {
                self.bus.settle()?;
                self.bus.request_sized(&payload, &size, expect)?
            }
            Err(e) => return Err(e),
        };
        let sid = request.answer_sid();
        // Skip the service byte and the echoed PID / info type (and frame number for mode 02).
        let skip = match request {
            Request::CurrentData { .. } | Request::VehicleInfo { .. } | Request::TestResults { .. } => 2,
            Request::FreezeFrame { .. } => 3,
            Request::StoredDtcs | Request::PendingDtcs | Request::ClearCodes => 1,
        };
        let echo_ok = |d: &[u8]| match request {
            Request::CurrentData { pid } | Request::FreezeFrame { pid, .. } => d.get(1) == Some(&pid),
            Request::VehicleInfo { info } => d.get(1) == Some(&info),
            Request::TestResults { tid } => d.get(1) == Some(&tid),
            _ => true,
        };
        Ok(messages
            .into_iter()
            .filter(|m| m.data.first() == Some(&sid) && echo_ok(&m.data) && m.data.len() >= skip)
            .map(|m| Answer {
                ecu: m.source,
                data: m.data[skip..].to_vec(),
            })
            .collect())
    }

    /// Mode 04: clears the emission-related diagnostic information of every ECU that answers
    /// (O-6). Sent once, never repeated by itself: the caller asks the user first and shows what
    /// each ECU said. No answer at all is reported as such (an empty list).
    pub fn clear_codes(&mut self) -> Result<Vec<(Ecu, Cleared)>> {
        let payload = Request::ClearCodes.payload();
        if !is_allowed(&payload) {
            return Err(Error::Framing(format!("refused to send {payload:02X?}")));
        }
        let messages = self.bus.request_sized(&payload, &pids::answer_len, None)?;
        Ok(messages
            .into_iter()
            .filter_map(|m| match m.data.as_slice() {
                [0x44, ..] => Some((m.source, Cleared::Yes)),
                [0x7F, 0x04, code, ..] => Some((m.source, Cleared::Refused(*code))),
                _ => None,
            })
            .collect())
    }

    /// Supported PIDs of a mode (01 or 02), or test IDs of mode 06, per ECU: walks `00`, `20`, `40`… while the last bit
    /// says the next range exists (O-3).
    pub fn supported(&mut self, service: u8) -> Result<BTreeMap<Ecu, BTreeSet<u8>>> {
        let mut out: BTreeMap<Ecu, BTreeSet<u8>> = BTreeMap::new();
        let mut base = 0u8;
        loop {
            let request = match service {
                mode::FREEZE_FRAME => Request::FreezeFrame { pid: base, frame: 0 },
                mode::TEST_RESULTS => Request::TestResults { tid: base },
                _ => Request::CurrentData { pid: base },
            };
            let answers = self.send(request)?;
            if service == mode::CURRENT_DATA && base == 0 && !answers.is_empty() {
                self.ecus = Some(answers.len());
                self.first_bitmap = answers.iter().map(|a| (a.ecu, a.data.clone())).collect();
            }
            let mut more = false;
            for a in answers {
                let set = out.entry(a.ecu).or_default();
                // Mode 06 puts a CID byte before the bitmap: the bitmap is the last 4 bytes.
                let bits = if service == mode::TEST_RESULTS && a.data.len() > 4 {
                    &a.data[a.data.len() - 4..]
                } else {
                    &a.data[..]
                };
                for pid in pids::supported_from_bitmap(base, bits) {
                    if pid % 0x20 == 0 {
                        more = true;
                    } else {
                        set.insert(pid);
                    }
                }
            }
            if !more || base >= 0xE0 {
                return Ok(out);
            }
            base += 0x20;
        }
    }

    /// Mode 06 (O-7, O-8): the supported test IDs (`06 00`, `06 20`, …), then each of them once.
    /// An ECU may answer one test ID with several messages, one per component (CID). An ECU that
    /// refuses `06 00` has no results: an empty answer, not an error.
    pub fn test_results(&mut self) -> Result<TestResults> {
        let supported = self.supported(mode::TEST_RESULTS)?;
        let tids: BTreeSet<u8> = supported.values().flatten().copied().collect();
        let mut results = Vec::new();
        for tid in tids {
            for a in self.send(Request::TestResults { tid })? {
                if let [cid, v1, v0, l1, l0, ..] = a.data[..] {
                    results.push(TestResult {
                        ecu: a.ecu,
                        tid,
                        cid,
                        value: u16::from(v1) << 8 | u16::from(v0),
                        limit: u16::from(l1) << 8 | u16::from(l0),
                    });
                }
            }
        }
        Ok(TestResults { supported, results })
    }

    /// Current value of one PID: data bytes per ECU.
    pub fn current(&mut self, pid: u8) -> Result<Vec<Answer>> {
        self.send(Request::CurrentData { pid })
    }

    /// Monitor status (PID 01) per ECU.
    pub fn readiness(&mut self) -> Result<Vec<(Ecu, Readiness)>> {
        Ok(self
            .current(0x01)?
            .into_iter()
            .filter_map(|a| pids::readiness(&a.data).map(|r| (a.ecu, r)))
            .collect())
    }

    /// Sensor layout from PID 13 / 1D support (O-4).
    pub fn o2_layout(supported: &BTreeSet<u8>) -> O2Layout {
        if supported.contains(&0x1D) && !supported.contains(&0x13) {
            O2Layout::FourBanks
        } else {
            O2Layout::TwoBanks
        }
    }

    /// Stored (mode 03) or pending (mode 07) codes per ECU. Several answer messages from one ECU
    /// are joined (three codes per message on the K-line).
    pub fn dtcs(&mut self, pending: bool) -> Result<BTreeMap<Ecu, Vec<Dtc>>> {
        let request = if pending {
            Request::PendingDtcs
        } else {
            Request::StoredDtcs
        };
        let mut out: BTreeMap<Ecu, Vec<Dtc>> = BTreeMap::new();
        for a in self.send(request)? {
            out.entry(a.ecu).or_default().extend(parse_pairs(&a.data));
        }
        Ok(out)
    }

    /// Freeze frame 0 per ECU: the code that stored it (PID 02) and every supported PID's value.
    pub fn freeze_frame(&mut self) -> Result<Vec<FreezeFrame>> {
        let supported = self.supported(mode::FREEZE_FRAME)?;
        let mut out = Vec::new();
        for (ecu, set) in supported {
            let mut frame = FreezeFrame {
                ecu,
                dtc: None,
                values: BTreeMap::new(),
            };
            for &pid in &set {
                for a in self.send(Request::FreezeFrame { pid, frame: 0 })? {
                    if a.ecu != ecu {
                        continue;
                    }
                    if pid == 0x02 {
                        frame.dtc = parse_pairs(&a.data).first().copied();
                    } else {
                        frame.values.insert(pid, a.data);
                    }
                }
            }
            // A frame without a code holds nothing (SAE J1979: DTC 0000 = no freeze frame).
            if frame.dtc.is_some() {
                out.push(frame);
            }
        }
        Ok(out)
    }

    /// Mode 09 item per ECU as raw bytes. On the K-line every message carries a counter and
    /// 4 bytes; messages are joined in counter order (O-5).
    pub fn vehicle_info_bytes(&mut self, info: u8) -> Result<BTreeMap<Ecu, Vec<u8>>> {
        let mut parts: BTreeMap<Ecu, Vec<(u8, Vec<u8>)>> = BTreeMap::new();
        for a in self.send(Request::VehicleInfo { info })? {
            if let Some((&n, rest)) = a.data.split_first() {
                parts.entry(a.ecu).or_default().push((n, rest.to_vec()));
            }
        }
        Ok(parts
            .into_iter()
            .map(|(ecu, mut msgs)| {
                msgs.sort_by_key(|(n, _)| *n);
                (ecu, msgs.into_iter().flat_map(|(_, d)| d).collect())
            })
            .collect())
    }

    /// VIN (`09 02`) per ECU: 17 characters after zero padding.
    pub fn vin(&mut self) -> Result<BTreeMap<Ecu, String>> {
        Ok(self
            .vehicle_info_bytes(0x02)?
            .into_iter()
            .map(|(ecu, b)| (ecu, text(&b)))
            .filter(|(_, t)| !t.is_empty())
            .collect())
    }

    /// Calibration IDs (`09 04`) per ECU: 16 bytes each, padded with zeros (SAE J1979). One ECU may
    /// have several (the FX35 2003 engine ECU has two).
    pub fn calibration_ids(&mut self) -> Result<BTreeMap<Ecu, Vec<String>>> {
        Ok(self
            .vehicle_info_bytes(0x04)?
            .into_iter()
            .map(|(ecu, b)| (ecu, b.chunks(16).map(text).filter(|t| !t.is_empty()).collect()))
            .collect())
    }

    /// Calibration verification numbers (`09 06`) per ECU: 4 bytes each, shown as hex.
    pub fn cvns(&mut self) -> Result<BTreeMap<Ecu, Vec<String>>> {
        Ok(self
            .vehicle_info_bytes(0x06)?
            .into_iter()
            .map(|(ecu, b)| {
                let list = b
                    .chunks_exact(4)
                    .map(|c| c.iter().map(|x| format!("{x:02X}")).collect::<String>())
                    .collect();
                (ecu, list)
            })
            .collect())
    }

    /// Mode 09 items the ECU says it has (`09 00`); empty if it does not answer mode 09 at all
    /// (optional before model year 2005).
    pub fn vehicle_info_supported(&mut self) -> Result<BTreeSet<u8>> {
        let mut out = BTreeSet::new();
        for a in self.send(Request::VehicleInfo { info: 0x00 })? {
            // K-line answer: 49 00 01 + 4 bitmap bytes (the 01 is the message counter).
            let bitmap = if a.data.len() >= 5 {
                &a.data[1..]
            } else {
                &a.data[..]
            };
            out.extend(pids::supported_from_bitmap(0, bitmap));
        }
        Ok(out)
    }
}

/// Printable characters of a mode 09 text item; zero padding and other bytes dropped.
fn text(bytes: &[u8]) -> String {
    bytes
        .iter()
        .filter(|b| b.is_ascii_graphic())
        .map(|&b| b as char)
        .collect()
}
