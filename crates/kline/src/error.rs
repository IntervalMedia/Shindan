use std::fmt;
use std::io;

/// Everything that can go wrong on the K-line.
#[derive(Debug)]
pub enum Error {
    /// The port itself failed (unplugged cable, driver error).
    Io(io::Error),
    /// No wake-up method got an answer; one line per attempt saying what came back.
    NoAnswer(Vec<String>),
    /// One wake-up attempt heard no answer (reported inside [`Error::NoAnswer`]).
    Silent(&'static str),
    /// The ECU answered the 5-baud address with key bytes this program does not know.
    KeyBytes(u8, u8),
    /// The ECU stopped sending in the middle of a message.
    Timeout(&'static str),
    /// The cable returned something other than the byte just sent (K-K-L echo, K1).
    Echo { sent: u8, got: Option<u8> },
    /// A message failed its checksum.
    Checksum { message: Vec<u8> },
    /// A message did not fit the framing rules.
    Framing(String),
    /// The ECU refused the request: `7F sid code`.
    Negative { sid: u8, code: u8 },
    /// A request was attempted without a session.
    NotConnected,
}

impl Error {
    /// Stable identifier for the UI to pick a translated message.
    pub fn kind(&self) -> &'static str {
        match self {
            Error::Io(_) => "io",
            Error::NoAnswer(_) | Error::Silent(_) => "no-answer",
            Error::KeyBytes(..) => "key-bytes",
            Error::Timeout(_) => "timeout",
            Error::Echo { .. } => "echo",
            Error::Checksum { .. } => "checksum",
            Error::Framing(_) => "framing",
            Error::Negative { .. } => "negative",
            Error::NotConnected => "not-connected",
        }
    }
}

pub(crate) fn hex(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|b| format!("{b:02X}"))
        .collect::<Vec<_>>()
        .join(" ")
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Io(e) => write!(f, "port error: {e}"),
            Error::NoAnswer(heard) if heard.is_empty() => write!(f, "the ECU does not answer"),
            Error::NoAnswer(heard) => write!(f, "the ECU does not answer: {}", heard.join("; ")),
            Error::Silent(what) => write!(f, "{what}"),
            Error::KeyBytes(a, b) => write!(f, "unknown key bytes {a:02X} {b:02X}"),
            Error::Timeout(what) => write!(f, "no data from the ECU while waiting for {what}"),
            Error::Echo { sent, got: Some(g) } => {
                write!(f, "cable echo: sent {sent:02X}, got {g:02X}")
            }
            Error::Echo { sent, got: None } => write!(f, "cable echo: sent {sent:02X}, got nothing"),
            Error::Checksum { message } => write!(f, "bad checksum: {}", hex(message)),
            Error::Framing(what) => write!(f, "bad message: {what}"),
            Error::Negative { sid, code } => write!(f, "the ECU refused {sid:02X}: code {code:02X}"),
            Error::NotConnected => write!(f, "not connected"),
        }
    }
}

impl std::error::Error for Error {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Error::Io(e) => Some(e),
            _ => None,
        }
    }
}

impl From<io::Error> for Error {
    fn from(e: io::Error) -> Self {
        Error::Io(e)
    }
}

pub type Result<T> = std::result::Result<T, Error>;
