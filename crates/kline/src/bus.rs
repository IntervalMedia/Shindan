//! Waking the ECU and exchanging messages. Rules K-1…K-9 refer to `docs/protocol.md` §4.

use std::collections::VecDeque;
use std::time::Duration;

use crate::error::{Error, Result};
use crate::frame::{self, checksum, Address, OBD_FUNCTIONAL};
use crate::link::Link;

/// Message baud rate of every protocol here.
pub const BAUD: u32 = 10_400;
/// Baud rate at which one `00` byte holds the line low for 25 ms (start bit + 8 zero bits).
pub const ZERO_BYTE_BAUD: u32 = 360;

/// How the session on the K-line was opened and is framed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Protocol {
    /// ISO 14230-4 (KWP2000) after the fast init.
    Kwp2000Fast,
    /// ISO 14230-4 (KWP2000) after the 5-baud init (key byte 2 = `8F`).
    Kwp2000Slow,
    /// ISO 9141-2 after the 5-baud init (key bytes `08 08` or `94 94`).
    Iso9141,
}

impl Protocol {
    pub fn id(self) -> &'static str {
        match self {
            Protocol::Kwp2000Fast => "iso14230-fast",
            Protocol::Kwp2000Slow => "iso14230-slow",
            Protocol::Iso9141 => "iso9141",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        [Protocol::Kwp2000Fast, Protocol::Kwp2000Slow, Protocol::Iso9141]
            .into_iter()
            .find(|p| p.id() == id)
    }

    fn kwp(self) -> bool {
        self != Protocol::Iso9141
    }
}

/// How to make the 25 ms low pulse of the fast init (K-3).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Wake {
    /// Hold the line low with the serial "break" signal.
    Break,
    /// Send one `00` byte at 360 baud.
    ZeroByte,
}

impl Wake {
    pub fn id(self) -> &'static str {
        match self {
            Wake::Break => "break",
            Wake::ZeroByte => "zero-byte",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        [Wake::Break, Wake::ZeroByte].into_iter().find(|w| w.id() == id)
    }
}

/// Timing. Defaults follow ISO 14230-4 / ISO 9141-2 with the margins of K-5.
#[derive(Debug, Clone, Copy)]
pub struct Timing {
    /// Quiet line before a wake-up (W5 ≥ 300 ms).
    pub idle_before_wake: Duration,
    /// Fast init: low part (TiniL = 25 ms) and the rest of the 50 ms wake-up (TWuP).
    pub wake_low: Duration,
    pub wake_high: Duration,
    /// Longest wait for the start of an ECU answer (P2; standard maximum 50 ms).
    pub p2_max: Duration,
    /// Wait after "response pending" (`7F sid 78`), P2* in ISO 14230.
    pub p2_extended: Duration,
    /// Quiet line before each request (P3 ≥ 55 ms).
    pub p3_min: Duration,
    /// Gap between our own bytes (P4: 5–20 ms).
    pub p4: Duration,
    /// Longest gap between bytes of one ECU message (P1 ≤ 20 ms) plus the USB delay.
    pub byte_gap: Duration,
    /// Silence that ends an ISO 9141-2 message whose checksum already matches (K-7).
    pub iso9141_end: Duration,
    /// How long to wait for the cable's echo of our bytes.
    pub echo: Duration,
    /// One bit of the 5-baud address byte (200 ms).
    pub slow_bit: Duration,
    /// Longest wait for the sync byte `55` after the address (W1 ≤ 300 ms).
    pub w1_max: Duration,
    /// Pause before answering the key bytes (W4 = 25–50 ms).
    pub w4: Duration,
    /// Quiet line awaited after a failed exchange before trying again (K-11).
    pub settle: Duration,
    /// After a wake-up that got an answer but failed (wrong key bytes, a broken handshake): the
    /// ECU may have opened a session, which ends after P3max (5 s). Waited before the next
    /// attempt, so it does not land in a half-open session (K-14).
    pub after_failed_wake: Duration,
    /// Most "response pending" (`7F sid 78`) answers accepted for one request (K-15).
    pub max_pending: usize,
}

impl Default for Timing {
    fn default() -> Self {
        Timing {
            idle_before_wake: Duration::from_millis(300),
            wake_low: Duration::from_millis(25),
            wake_high: Duration::from_millis(25),
            p2_max: Duration::from_millis(100),
            p2_extended: Duration::from_millis(5000),
            p3_min: Duration::from_millis(60),
            p4: Duration::from_millis(5),
            byte_gap: Duration::from_millis(80),
            iso9141_end: Duration::from_millis(20),
            echo: Duration::from_millis(60),
            slow_bit: Duration::from_millis(200),
            w1_max: Duration::from_millis(400),
            w4: Duration::from_millis(30),
            settle: Duration::from_millis(300),
            after_failed_wake: Duration::from_millis(5000),
            max_pending: 10,
        }
    }
}

/// An open session.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Session {
    pub protocol: Protocol,
    pub key_bytes: [u8; 2],
    /// The cable returns every byte we send (true for all K-K-L cables: one wire for both ways).
    pub echo: bool,
    /// Address of the ECU that answered the init, when the init tells it.
    pub ecu: Option<u8>,
}

/// One ECU answer with the framing removed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Message {
    pub source: Option<u8>,
    pub data: Vec<u8>,
}

pub struct Bus<L: Link> {
    link: L,
    timing: Timing,
    session: Option<Session>,
    /// Bytes already read that belong to the next answer (K-4).
    pending: VecDeque<u8>,
    /// Header of KWP2000 requests: OBD functional, or one ECU (Consult II, §11).
    address: Address,
}

/// The ISO 9141-2 / ISO 14230 5-baud address of the OBD ECUs.
const SLOW_ADDRESS: u8 = OBD_FUNCTIONAL;
/// StartCommunication (ISO 14230-2) and its positive answer.
const START_COMMUNICATION: u8 = 0x81;
const START_COMMUNICATION_OK: u8 = 0xC1;
const NEGATIVE: u8 = 0x7F;
const RESPONSE_PENDING: u8 = 0x78;

impl<L: Link> Bus<L> {
    pub fn new(link: L) -> Self {
        Self::with_timing(link, Timing::default())
    }

    pub fn with_timing(link: L, timing: Timing) -> Self {
        Bus {
            link,
            timing,
            session: None,
            pending: VecDeque::new(),
            address: Address::OBD,
        }
    }

    pub fn session(&self) -> Option<&Session> {
        self.session.as_ref()
    }

    pub fn timing(&self) -> &Timing {
        &self.timing
    }

    pub fn link(&self) -> &L {
        &self.link
    }

    pub fn link_mut(&mut self) -> &mut L {
        &mut self.link
    }

    pub fn into_link(self) -> L {
        self.link
    }

    /// Wakes the ECU, trying the protocols in `order` (K-2). The 5-baud init is done at most once:
    /// its key bytes decide between ISO 9141-2 and ISO 14230. When nothing works, the error says
    /// what each attempt heard (K-10): silence, only the cable's echo, or which bytes.
    pub fn connect(&mut self, order: &[Protocol], wake: Wake) -> Result<Session> {
        self.session = None;
        self.address = Address::OBD;
        let mut slow_tried = false;
        let mut heard = Vec::new();
        for &p in order {
            let (name, attempt) = match p {
                Protocol::Kwp2000Fast => ("fast init", self.fast_init(wake)),
                Protocol::Kwp2000Slow | Protocol::Iso9141 if !slow_tried => {
                    slow_tried = true;
                    ("5-baud init", self.slow_init())
                }
                _ => continue,
            };
            match attempt {
                Ok(s) => {
                    self.session = Some(s.clone());
                    return Ok(s);
                }
                // The port itself failed: no point trying further.
                Err(e @ Error::Io(_)) => return Err(e),
                Err(e) => {
                    // Something answered: let a session it may have opened run out (K-14).
                    if !matches!(e, Error::Silent(_)) {
                        self.link.sleep(self.timing.after_failed_wake);
                    }
                    heard.push(format!("{name}: {e}"));
                }
            }
        }
        Err(Error::NoAnswer(heard))
    }

    /// Fast init addressed to one ECU (ISO 14230-2 physical addressing): Nissan Consult II, §11.
    /// Every request of the session then goes to that ECU.
    pub fn connect_to(&mut self, address: Address, wake: Wake) -> Result<Session> {
        self.session = None;
        self.address = address;
        match self.fast_init(wake) {
            Ok(s) => {
                self.session = Some(s.clone());
                Ok(s)
            }
            Err(e @ Error::Io(_)) => Err(e),
            Err(e) => Err(Error::NoAnswer(vec![format!(
                "fast init to {:02X}: {e}",
                address.target
            )])),
        }
    }

    /// Forgets the session. No message is sent: the ECU closes it by itself after P3max (5 s).
    pub fn close(&mut self) {
        self.session = None;
    }

    fn quiet_line(&mut self) -> Result<()> {
        self.link.set_baud(BAUD)?;
        self.link.set_break(false)?;
        self.link.sleep(self.timing.idle_before_wake);
        self.link.discard_input()?;
        self.pending.clear();
        Ok(())
    }

    /// ISO 14230-2 fast init: 25 ms low, 25 ms high, then StartCommunication (K-3).
    fn fast_init(&mut self, wake: Wake) -> Result<Session> {
        self.quiet_line()?;
        let t = self.timing;
        match wake {
            Wake::Break => {
                self.link.set_break(true)?;
                self.link.sleep(t.wake_low);
                self.link.set_break(false)?;
                self.link.sleep(t.wake_high);
            }
            Wake::ZeroByte => {
                // Start bit and 8 zero bits at 360 baud: 9 × 2.78 ms = 25 ms low. The baud rate is
                // changed back only after the byte has left (30 ms), so the high part is the rest.
                self.link.set_baud(ZERO_BYTE_BAUD)?;
                self.link.write(&[0x00])?;
                let settle = Duration::from_millis(30);
                self.link.sleep(settle);
                self.link.set_baud(BAUD)?;
                self.link.sleep((t.wake_low + t.wake_high).saturating_sub(settle));
            }
        }
        // The wake-up pattern comes back from the cable as junk.
        self.link.discard_input()?;
        let mut echo = None;
        self.send(
            &frame::kwp_request_to(self.address, &[START_COMMUNICATION]),
            &mut echo,
        )?;
        let answer = match self.read_message(Protocol::Kwp2000Fast, t.p2_max, &|_| None)? {
            Some(m) => m,
            None if echo == Some(true) => return Err(Error::Silent("only the cable's echo came back")),
            None => return Err(Error::Silent("nothing came back, not even the cable's echo")),
        };
        match answer.data.as_slice() {
            [START_COMMUNICATION_OK, kb1, kb2, ..] => Ok(Session {
                protocol: Protocol::Kwp2000Fast,
                key_bytes: [*kb1, *kb2],
                echo: echo.unwrap_or(false),
                ecu: answer.source,
            }),
            other => Err(Error::Framing(format!(
                "unexpected answer {}",
                crate::error::hex(other)
            ))),
        }
    }

    /// 5-baud init (ISO 9141-2 and ISO 14230-2): address `33` at 5 baud, sync `55`, key bytes,
    /// inverted key byte 2, inverted address (K-6).
    fn slow_init(&mut self) -> Result<Session> {
        self.quiet_line()?;
        let t = self.timing;
        // Start bit (low), 8 data bits LSB first, stop bit (high). Low is "break on".
        let mut bits = vec![false];
        bits.extend((0..8).map(|i| SLOW_ADDRESS >> i & 1 == 1));
        bits.push(true);
        for bit in bits {
            self.link.set_break(!bit)?;
            self.link.sleep(t.slow_bit);
        }
        self.link.discard_input()?;
        let sync = match self.link.read(t.w1_max)? {
            None => return Err(Error::Silent("no sync byte after the address")),
            Some(b) => b,
        };
        if sync != 0x55 {
            return Err(Error::Framing(format!("sync byte {sync:02X}, expected 55")));
        }
        let kb1 = self.link.read(t.byte_gap)?.ok_or(Error::Timeout("key byte 1"))?;
        let kb2 = self.link.read(t.byte_gap)?.ok_or(Error::Timeout("key byte 2"))?;
        let protocol = match (kb1, kb2) {
            (_, 0x8F) => Protocol::Kwp2000Slow,
            (0x08, 0x08) | (0x94, 0x94) => Protocol::Iso9141,
            _ => return Err(Error::KeyBytes(kb1, kb2)),
        };
        self.link.sleep(t.w4);
        self.link.write(&[!kb2])?;
        // Echo of our byte (K-K-L cable), then the inverted address. `!kb2` never equals `CC`.
        let first = self.link.read(t.echo + t.w4 * 2)?;
        let (echo, inverted) = match first {
            Some(b) if b == !kb2 => (true, self.link.read(t.w4 * 3)?),
            other => (false, other),
        };
        match inverted {
            Some(b) if b == !SLOW_ADDRESS => {}
            Some(b) => return Err(Error::Framing(format!("inverted address {b:02X}, expected CC"))),
            None => return Err(Error::Timeout("inverted address")),
        }
        Ok(Session {
            protocol,
            key_bytes: [kb1, kb2],
            echo,
            ecu: None,
        })
    }

    /// Sends one request and returns every answer that arrives within P2 of the previous one
    /// (several ECUs may answer one functional request). `7F sid 78` extends the wait (K-8).
    pub fn request(&mut self, payload: &[u8]) -> Result<Vec<Message>> {
        self.request_sized(payload, &|_| None, None)
    }

    /// Like [`Bus::request`], with the length of an ISO 9141-2 answer known from its first data
    /// bytes: `size(data so far)` returns the number of data bytes once it can tell (K-7). Without
    /// it, an answer whose first bytes happen to add up to the next byte ends too early.
    ///
    /// `expect`: how many answer messages make the exchange complete (one per ECU for a
    /// single-message service), so the wait for more answers can be skipped (K-12).
    pub fn request_sized(
        &mut self,
        payload: &[u8],
        size: &dyn Fn(&[u8]) -> Option<usize>,
        expect: Option<usize>,
    ) -> Result<Vec<Message>> {
        let session = self.session.clone().ok_or(Error::NotConnected)?;
        let t = self.timing;
        self.wait_quiet()?;
        let msg = match session.protocol {
            Protocol::Iso9141 => frame::iso9141_request(payload),
            _ => frame::kwp_request_to(self.address, payload),
        };
        let mut echo = Some(session.echo);
        self.send(&msg, &mut echo)?;
        let sid = payload.first().copied().unwrap_or(0);
        let mut out = Vec::new();
        // ECUs that answered this request: positively, or refused it (K-15). Anything else on the
        // line is kept but does not complete the exchange.
        let mut done = std::collections::BTreeSet::new();
        let mut pending = 0;
        let mut wait = t.p2_max;
        while let Some(m) = self.read_message(session.protocol, wait, size)? {
            if let [NEGATIVE, s, RESPONSE_PENDING] = m.data.as_slice() {
                if *s == sid && pending < t.max_pending {
                    pending += 1;
                    wait = t.p2_extended;
                    continue;
                }
            }
            let answers_this = match m.data.as_slice() {
                [NEGATIVE, s, ..] => *s == sid,
                [first, ..] => *first == sid.wrapping_add(0x40),
                [] => false,
            };
            if answers_this {
                done.insert(m.source);
            }
            out.push(m);
            if expect.is_some_and(|n| done.len() >= n) {
                break;
            }
            wait = t.p2_max;
        }
        Ok(out)
    }

    /// Writes a message byte by byte with P4 between bytes, then checks the cable's echo (K-4).
    /// `echo`: `Some(known)`, or `None` to find out (the first exchange after a fast init).
    fn send(&mut self, msg: &[u8], echo: &mut Option<bool>) -> Result<()> {
        self.link.discard_input()?;
        self.pending.clear();
        for (i, b) in msg.iter().enumerate() {
            if i > 0 {
                self.link.sleep(self.timing.p4);
            }
            self.link.write(&[*b])?;
        }
        match *echo {
            Some(false) => Ok(()),
            Some(true) => {
                for &sent in msg {
                    let got = self.link.read(self.timing.echo)?;
                    if got != Some(sent) {
                        return Err(Error::Echo { sent, got });
                    }
                }
                Ok(())
            }
            None => {
                // Read as many bytes as were sent; if they are exactly our message, it is the echo.
                // Otherwise they are the start of the answer and go back for the reader.
                let mut seen = Vec::new();
                for &sent in msg {
                    match self.link.read(self.timing.echo)? {
                        Some(b) => {
                            seen.push(b);
                            if b != sent {
                                break;
                            }
                        }
                        None => break,
                    }
                }
                if seen == msg {
                    *echo = Some(true);
                } else {
                    *echo = Some(false);
                    self.pending.extend(seen);
                }
                Ok(())
            }
        }
    }

    /// Waits until the line has been quiet for P3 before we talk (K-5). An ECU may still be sending
    /// the rest of a long answer (eight messages for two calibration IDs take a second); talking
    /// over it garbles both. Whatever arrives meanwhile is thrown away.
    fn wait_quiet(&mut self) -> Result<()> {
        self.quiet_for(self.timing.p3_min)
    }

    /// After a failed exchange: waits for a longer quiet line before the next request (K-11). The
    /// ECU may have paused in the middle of an answer and still be finishing it.
    pub fn settle(&mut self) -> Result<()> {
        self.quiet_for(self.timing.settle)
    }

    fn quiet_for(&mut self, quiet: Duration) -> Result<()> {
        self.pending.clear();
        // An ECU that never stops would be a fault: give up after about 1 KB of chatter.
        for _ in 0..1024 {
            if self.link.read(quiet)?.is_none() {
                return Ok(());
            }
        }
        Err(Error::Timeout("a quiet line"))
    }

    fn next(&mut self, timeout: Duration) -> Result<Option<u8>> {
        if let Some(b) = self.pending.pop_front() {
            return Ok(Some(b));
        }
        Ok(self.link.read(timeout)?)
    }

    /// Reads one message: `None` if nothing starts within `first`.
    fn read_message(
        &mut self,
        protocol: Protocol,
        first: Duration,
        size: &dyn Fn(&[u8]) -> Option<usize>,
    ) -> Result<Option<Message>> {
        let Some(b) = self.next(first)? else {
            return Ok(None);
        };
        let mut buf = vec![b];
        let parsed = if protocol.kwp() {
            // Length from the header (ISO 14230-2): every header format is accepted (K-7).
            loop {
                if let Some(total) = frame::kwp_total_len(&buf) {
                    if buf.len() >= total {
                        break;
                    }
                }
                let b = self
                    .next(self.timing.byte_gap)?
                    .ok_or(Error::Timeout("the rest of a message"))?;
                buf.push(b);
            }
            frame::parse_kwp(&buf)?
        } else {
            // ISO 9141-2 has no length byte. The length comes from the answer's first data bytes
            // when the caller knows the service; otherwise the message ends at a short silence
            // once the checksum matches, or at a long one regardless (K-7).
            loop {
                let n = buf.len();
                if let Some(data) = buf.get(3..).and_then(size) {
                    let total = 3 + data.min(frame::ISO9141_MAX_DATA) + 1;
                    if n >= total {
                        break;
                    }
                    let b = self
                        .next(self.timing.byte_gap)?
                        .ok_or(Error::Timeout("the rest of a message"))?;
                    buf.push(b);
                    continue;
                }
                let complete = n >= 5 && checksum(&buf[..n - 1]) == buf[n - 1];
                let wait = if complete {
                    self.timing.iso9141_end
                } else {
                    self.timing.byte_gap
                };
                match self.next(wait)? {
                    Some(b) => {
                        buf.push(b);
                        if buf.len() > 4 + frame::ISO9141_MAX_DATA {
                            return Err(Error::Framing("ISO 9141-2 message too long".into()));
                        }
                    }
                    None => break,
                }
            }
            frame::parse_9141(&buf)?
        };
        Ok(Some(Message {
            source: parsed.source,
            data: parsed.data,
        }))
    }
}
