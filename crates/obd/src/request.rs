//! The only OBD-II requests this program can send to a car.
//!
//! A request is a value of [`Request`]; there is no way to send arbitrary bytes through
//! [`crate::Client`]. Every variant reads, except [`Request::ClearCodes`], which the program
//! sends only after the user confirms it (`docs/protocol.md` §5, rule O-6). Mode `06` reads the
//! results of tests the ECU ran by itself (O-7, O-8); it starts none. On-board test control
//! (mode `08`, which runs tests such as the EVAP leak test) and every manufacturer service are
//! absent on purpose; Consult II has its own list in [`crate::consult`]. The test
//! `only_allowed_requests_reach_the_wire` checks every byte the simulator receives against both.

/// SAE J1979 service ("mode") numbers this program uses.
pub mod mode {
    pub const CURRENT_DATA: u8 = 0x01;
    pub const FREEZE_FRAME: u8 = 0x02;
    pub const STORED_DTCS: u8 = 0x03;
    pub const CLEAR_DTCS: u8 = 0x04;
    pub const TEST_RESULTS: u8 = 0x06;
    pub const PENDING_DTCS: u8 = 0x07;
    pub const VEHICLE_INFO: u8 = 0x09;
}

/// An SAE J1979 request.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Request {
    /// Mode 01: current value of a PID (`00`, `20`, … list the supported PIDs).
    CurrentData { pid: u8 },
    /// Mode 02: freeze-frame value of a PID. Frame 0 is the only one OBD-II requires.
    FreezeFrame { pid: u8, frame: u8 },
    /// Mode 03: confirmed fault codes.
    StoredDtcs,
    /// Mode 06: result of one on-board test (`00`, `20`, … list the supported test IDs). Reads
    /// what the ECU found the last time it ran the test (O-7, O-8).
    TestResults { tid: u8 },
    /// Mode 07: pending fault codes (seen in the current or last drive cycle).
    PendingDtcs,
    /// Mode 09: vehicle information (`00` supported, `02` VIN, `04` calibration ID).
    VehicleInfo { info: u8 },
    /// Mode 04: clears codes, freeze frames, test results and the readiness of every monitor.
    /// Sent only by [`crate::Client::clear_codes`], after the user confirms (O-6).
    ClearCodes,
}

impl Request {
    /// The bytes after the header.
    pub fn payload(&self) -> Vec<u8> {
        match *self {
            Request::CurrentData { pid } => vec![mode::CURRENT_DATA, pid],
            Request::FreezeFrame { pid, frame } => vec![mode::FREEZE_FRAME, pid, frame],
            Request::StoredDtcs => vec![mode::STORED_DTCS],
            Request::PendingDtcs => vec![mode::PENDING_DTCS],
            Request::TestResults { tid } => vec![mode::TEST_RESULTS, tid],
            Request::VehicleInfo { info } => vec![mode::VEHICLE_INFO, info],
            Request::ClearCodes => vec![mode::CLEAR_DTCS],
        }
    }

    /// Service byte of a positive answer: request service + `40`.
    pub fn answer_sid(&self) -> u8 {
        self.payload()[0] + 0x40
    }
}

/// Is this payload one the program may send? Used by the tests to check the wire, and by the
/// client as a last guard. StartCommunication (`81`) belongs to the wake-up and is allowed too.
pub fn is_allowed(payload: &[u8]) -> bool {
    match payload {
        [0x81] => true,
        [mode::CURRENT_DATA, _] => true,
        [mode::FREEZE_FRAME, _, _] => true,
        [mode::STORED_DTCS] | [mode::PENDING_DTCS] => true,
        [mode::CLEAR_DTCS] => true,
        [mode::TEST_RESULTS, _] => true,
        [mode::VEHICLE_INFO, info] => matches!(info, 0x00..=0x06),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_request_is_allowed() {
        let all = [
            Request::CurrentData { pid: 0x0C },
            Request::FreezeFrame { pid: 0x02, frame: 0 },
            Request::StoredDtcs,
            Request::PendingDtcs,
            Request::VehicleInfo { info: 0x02 },
            Request::TestResults { tid: 0x00 },
            Request::TestResults { tid: 0x05 },
            Request::ClearCodes,
        ];
        for r in all {
            assert!(is_allowed(&r.payload()), "{r:?}");
        }
    }

    #[test]
    fn writing_services_are_refused() {
        for p in [
            &[0x08, 0x01][..],   // on-board test control (EVAP leak test)
            &[0x04, 0x00],       // mode 04 takes no parameters
            &[0x05, 0x01],       // not used
            &[0x06],             // mode 06 needs a test ID
            &[0x06, 0x01, 0x00], // and nothing after it
            &[0x14, 0xFF, 0x00], // KWP2000 clear diagnostic information
            &[0x27, 0x01],       // security access
            &[0x30, 0x10],       // actuator control
            &[0x31, 0x01],       // start routine
            &[0x3B, 0x01],       // write data
            &[0x3D, 0x00],       // write memory
            &[0x10, 0x85],       // programming session
            &[0x21, 0x01],       // Consult II read: only through crate::consult, to one ECU
        ] {
            assert!(!is_allowed(p), "{p:02X?}");
        }
    }
}
