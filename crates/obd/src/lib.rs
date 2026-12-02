//! OBD-II (SAE J1979) over the K-line: the requests this program may send, the client,
//! parameter and fault-code decoding, the Consult II probe, and a simulated ECU for development
//! without a car.
//!
//! Everything here reads, except clearing codes (mode 04), which is sent only after the user
//! confirms it. No on-board tests (mode 08), no manufacturer service outside the Consult II
//! allow-list. See `docs/protocol.md` §5 and §11.

pub mod client;
pub mod consult;
pub mod dtc;
pub mod pids;
pub mod recording;
pub mod request;
pub mod sim;

pub use client::{Answer, Cleared, Client, Ecu, FreezeFrame};
pub use dtc::Dtc;
pub use pids::{Monitor, O2Layout, Param, Readiness};
pub use request::Request;
pub use sim::{Faults, SimConfig, SimEcu};
