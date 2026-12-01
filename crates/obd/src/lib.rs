//! Read-only OBD-II (SAE J1979) over the K-line: the requests this program may send, the client,
//! parameter and fault-code decoding, and a simulated ECU for development without a car.
//!
//! The client never sends anything that changes the car: no clearing of codes (mode 04), no
//! on-board tests (mode 08), no manufacturer services. See `docs/protocol.md`.

pub mod client;
pub mod dtc;
pub mod pids;
pub mod recording;
pub mod request;
pub mod sim;

pub use client::{Answer, Client, Ecu, FreezeFrame};
pub use dtc::Dtc;
pub use pids::{Monitor, O2Layout, Param, Readiness};
pub use request::Request;
pub use sim::{Faults, SimConfig, SimEcu};
