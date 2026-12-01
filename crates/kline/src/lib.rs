//! K-line transport for diagnostics over the OBD-II connector, pin 7: wake-up (ISO 14230 fast init
//! or 5-baud init), message framing (ISO 14230-2 or ISO 9141-2), timing and the exchange log.
//!
//! This crate moves bytes; it does not decide what is sent. Which requests may reach the car is
//! decided one level up, in the `obd` crate. Every rule here is in `docs/protocol.md`.

pub mod bus;
pub mod error;
pub mod frame;
pub mod link;
pub mod trace;

pub use bus::{Bus, Message, Protocol, Session, Timing, Wake};
pub use error::{Error, Result};
pub use link::{precise_sleep, Link};
