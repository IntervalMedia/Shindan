//! Message framing on the K-line. Sources: ISO 14230-2 (header formats, checksum), ISO 14230-4 and
//! ISO 9141-2 / SAE J1979 (OBD headers). Details and rule numbers in `docs/protocol.md` §3.

use crate::error::{Error, Result};

/// Address of the diagnostic tester (SAE J1979, ISO 14230-4).
pub const TESTER: u8 = 0xF1;
/// Functional address of all OBD ECUs (ISO 14230-4; also the 5-baud init address of ISO 9141-2).
pub const OBD_FUNCTIONAL: u8 = 0x33;
/// ISO 9141-2 OBD request header (SAE J1979).
pub const ISO9141_REQUEST: [u8; 3] = [0x68, 0x6A, TESTER];
/// First two bytes of an ISO 9141-2 OBD response header; the third is the ECU address.
pub const ISO9141_RESPONSE: [u8; 2] = [0x48, 0x6B];
/// Most data bytes in one ISO 9141-2 OBD message (SAE J1979).
pub const ISO9141_MAX_DATA: usize = 7;

/// Sum of all bytes modulo 256 (ISO 14230-2 and ISO 9141-2 use the same checksum).
pub fn checksum(bytes: &[u8]) -> u8 {
    bytes.iter().fold(0u8, |a, b| a.wrapping_add(*b))
}

fn with_checksum(mut msg: Vec<u8>) -> Vec<u8> {
    msg.push(checksum(&msg));
    msg
}

/// Who a KWP2000 request goes to (ISO 14230-2 header).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Address {
    /// Format bits 7–6: `C0` functional, `80` physical.
    pub mode: u8,
    pub target: u8,
    pub source: u8,
}

impl Address {
    /// OBD-II: all emission ECUs, functional address `33`, tester `F1` (ISO 14230-4).
    pub const OBD: Address = Address {
        mode: 0xC0,
        target: OBD_FUNCTIONAL,
        source: TESTER,
    };

    /// One ECU by its own address.
    pub fn physical(target: u8, source: u8) -> Self {
        Address {
            mode: 0x80,
            target,
            source,
        }
    }
}

/// ISO 14230-4 request: functional address 0x33, tester 0xF1, length in the format byte when it
/// fits (1–63), otherwise in a separate length byte.
pub fn kwp_request(payload: &[u8]) -> Vec<u8> {
    kwp_request_to(Address::OBD, payload)
}

/// ISO 14230-2 request with the given addresses.
pub fn kwp_request_to(to: Address, payload: &[u8]) -> Vec<u8> {
    let mut msg = Vec::with_capacity(payload.len() + 5);
    if (1..=63).contains(&payload.len()) {
        msg.push(to.mode | payload.len() as u8);
        msg.extend([to.target, to.source]);
    } else {
        msg.extend([to.mode, to.target, to.source, payload.len() as u8]);
    }
    msg.extend_from_slice(payload);
    with_checksum(msg)
}

/// ISO 9141-2 request: header `68 6A F1`, data, checksum.
pub fn iso9141_request(payload: &[u8]) -> Vec<u8> {
    let mut msg = ISO9141_REQUEST.to_vec();
    msg.extend_from_slice(payload);
    with_checksum(msg)
}

/// Total length of an ISO 14230-2 message (header, data, checksum) once enough of its start is
/// known, or `None` while the header is still incomplete.
///
/// Format byte: bits 7–6 address mode (`00` none, `10` physical, `11` functional, `01` CARB),
/// bits 5–0 data length; length 0 means a separate length byte follows the header.
pub fn kwp_total_len(head: &[u8]) -> Option<usize> {
    let fmt = *head.first()?;
    let addressed = fmt & 0xC0 != 0;
    let in_fmt = (fmt & 0x3F) as usize;
    let header = 1 + if addressed { 2 } else { 0 } + usize::from(in_fmt == 0);
    let len = if in_fmt == 0 {
        *head.get(header - 1)? as usize
    } else {
        in_fmt
    };
    Some(header + len + 1)
}

/// One received message with the framing removed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Parsed {
    pub target: Option<u8>,
    /// Address of the ECU that sent it (`None` for an ISO 14230 message without addresses).
    pub source: Option<u8>,
    pub data: Vec<u8>,
}

fn check(msg: &[u8]) -> Result<()> {
    match msg.split_last() {
        Some((cs, body)) if checksum(body) == *cs => Ok(()),
        _ => Err(Error::Checksum {
            message: msg.to_vec(),
        }),
    }
}

/// Parses a complete ISO 14230-2 message.
pub fn parse_kwp(msg: &[u8]) -> Result<Parsed> {
    let total = kwp_total_len(msg).ok_or_else(|| Error::Framing("short header".into()))?;
    if total != msg.len() {
        return Err(Error::Framing(format!("length {} ≠ {}", msg.len(), total)));
    }
    check(msg)?;
    let fmt = msg[0];
    let addressed = fmt & 0xC0 != 0;
    let (target, source, mut i) = if addressed {
        (Some(msg[1]), Some(msg[2]), 3)
    } else {
        (None, None, 1)
    };
    if fmt & 0x3F == 0 {
        i += 1;
    }
    Ok(Parsed {
        target,
        source,
        data: msg[i..msg.len() - 1].to_vec(),
    })
}

/// Parses a complete ISO 9141-2 OBD response (`48 6B src data… cs`).
pub fn parse_9141(msg: &[u8]) -> Result<Parsed> {
    if msg.len() < 5 {
        return Err(Error::Framing(format!("{} bytes", msg.len())));
    }
    check(msg)?;
    if msg[..2] != ISO9141_RESPONSE {
        return Err(Error::Framing(format!("header {:02X} {:02X}", msg[0], msg[1])));
    }
    if msg.len() - 4 > ISO9141_MAX_DATA {
        return Err(Error::Framing(format!("{} data bytes", msg.len() - 4)));
    }
    Ok(Parsed {
        target: Some(msg[1]),
        source: Some(msg[2]),
        data: msg[3..msg.len() - 1].to_vec(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn start_communication_request() {
        // ISO 14230-4 StartCommunication with functional addressing.
        assert_eq!(kwp_request(&[0x81]), vec![0xC1, 0x33, 0xF1, 0x81, 0x66]);
    }

    #[test]
    fn obd_request_rpm() {
        assert_eq!(
            kwp_request(&[0x01, 0x0C]),
            vec![0xC2, 0x33, 0xF1, 0x01, 0x0C, 0xF3]
        );
        assert_eq!(
            iso9141_request(&[0x01, 0x0C]),
            vec![0x68, 0x6A, 0xF1, 0x01, 0x0C, 0xD0]
        );
    }

    #[test]
    fn physical_request() {
        // Consult II start: physical address 10 from tester FC (docs/protocol.md §11).
        assert_eq!(
            kwp_request_to(Address::physical(0x10, 0xFC), &[0x81]),
            vec![0x81, 0x10, 0xFC, 0x81, 0x0E]
        );
    }

    #[test]
    fn header_formats() {
        // Addresses, length in the format byte.
        assert_eq!(kwp_total_len(&[0x83]), Some(1 + 2 + 3 + 1));
        // No addresses, length in the format byte (Nissan one-byte header).
        assert_eq!(kwp_total_len(&[0x05]), Some(1 + 5 + 1));
        // Addresses, separate length byte: incomplete until the length byte is known.
        assert_eq!(kwp_total_len(&[0x80, 0xF1]), None);
        assert_eq!(kwp_total_len(&[0x80, 0xF1, 0x10, 0x45]), Some(4 + 0x45 + 1));
        // No addresses, separate length byte.
        assert_eq!(kwp_total_len(&[0x00, 0x02]), Some(2 + 2 + 1));
    }

    #[test]
    fn parse_start_communication_answer() {
        let msg = [0x83, 0xF1, 0x10, 0xC1, 0xE9, 0x8F];
        let mut full = msg.to_vec();
        full.push(checksum(&msg));
        let p = parse_kwp(&full).expect("valid");
        assert_eq!(p.source, Some(0x10));
        assert_eq!(p.data, vec![0xC1, 0xE9, 0x8F]);
    }

    #[test]
    fn checksum_error_is_reported() {
        assert!(matches!(
            parse_kwp(&[0x81, 0xF1, 0x10, 0x41, 0x00]),
            Err(Error::Checksum { .. })
        ));
    }

    #[test]
    fn parse_9141_answer() {
        let mut m = vec![0x48, 0x6B, 0x10, 0x41, 0x0C, 0x0B, 0xB8];
        m.push(checksum(&m));
        let p = parse_9141(&m).expect("valid");
        assert_eq!(p.source, Some(0x10));
        assert_eq!(p.data, vec![0x41, 0x0C, 0x0B, 0xB8]);
    }
}
