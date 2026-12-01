//! Fault codes (DTC) as SAE J1979 sends them: two bytes per code (SAE J2012 format).

use serde::Serialize;

/// A fault code such as `P0455`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Dtc(pub u16);

impl Dtc {
    /// Bits 15–14: system letter (P powertrain, C chassis, B body, U network); then four digits:
    /// bits 13–12 (0–3), 11–8, 7–4, 3–0 (hex).
    pub fn code(&self) -> String {
        let letter = ['P', 'C', 'B', 'U'][(self.0 >> 14) as usize];
        format!("{letter}{:01X}{:03X}", (self.0 >> 12) & 0x3, self.0 & 0x0FFF)
    }
}

impl Serialize for Dtc {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.code())
    }
}

/// Codes in the data of a mode 03 / 07 / freeze-frame answer: pairs of bytes; `00 00` is padding.
pub fn parse_pairs(data: &[u8]) -> Vec<Dtc> {
    data.chunks_exact(2)
        .map(|c| Dtc(u16::from(c[0]) << 8 | u16::from(c[1])))
        .filter(|d| d.0 != 0)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn letters_and_digits() {
        assert_eq!(Dtc(0x0455).code(), "P0455");
        assert_eq!(Dtc(0x0133).code(), "P0133");
        assert_eq!(Dtc(0x1148).code(), "P1148");
        assert_eq!(Dtc(0x4123).code(), "C0123");
        assert_eq!(Dtc(0x8001).code(), "B0001");
        assert_eq!(Dtc(0xC100).code(), "U0100");
        assert_eq!(Dtc(0x3456).code(), "P3456");
    }

    #[test]
    fn padding_is_dropped() {
        assert_eq!(
            parse_pairs(&[0x04, 0x55, 0x00, 0x00, 0x03, 0x00]),
            vec![Dtc(0x0455), Dtc(0x0300)]
        );
    }
}
