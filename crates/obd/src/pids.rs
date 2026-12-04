//! Mode 01 / 02 parameters and their conversions. Source: SAE J1979 (formulas as published in the
//! standard's PID table; the same table is public in many places, e.g. the Wikipedia article
//! "OBD-II PIDs"). `docs/protocol.md` §6 lists them with the source of each.

use serde::Serialize;

/// One value shown to the user. Some PIDs carry two values (an O2 sensor: voltage and trim).
#[derive(Debug, Clone, Copy, Serialize)]
pub struct Param {
    /// Stable id for the UI and recordings, e.g. `rpm`.
    pub id: &'static str,
    pub pid: u8,
    pub unit: &'static str,
    /// Which bytes of the answer and how: see [`Formula`].
    #[serde(skip)]
    pub formula: Formula,
}

#[derive(Debug, Clone, Copy)]
pub enum Formula {
    /// `A × k + b`
    A(f64, f64),
    /// `B × k + b` (second byte)
    B(f64, f64),
    /// `(256A + B) × k + b`
    Ab(f64, f64),
    /// Raw byte A (status codes shown as text by the UI).
    RawA,
    /// Raw byte B.
    RawB,
}

const PCT: f64 = 100.0 / 255.0;
const TRIM: f64 = 100.0 / 128.0;

macro_rules! p {
    ($id:literal, $pid:literal, $unit:literal, $f:expr) => {
        Param {
            id: $id,
            pid: $pid,
            unit: $unit,
            formula: $f,
        }
    };
}

/// Every parameter this program decodes. O2 sensors (PIDs 14–1B) are listed separately because
/// their names depend on PID 13 or 1D ([`o2_params`]).
pub const PARAMS: &[Param] = &[
    p!("fuel_sys1", 0x03, "", Formula::RawA),
    p!("fuel_sys2", 0x03, "", Formula::RawB),
    p!("load", 0x04, "%", Formula::A(PCT, 0.0)),
    p!("ect", 0x05, "°C", Formula::A(1.0, -40.0)),
    p!("stft1", 0x06, "%", Formula::A(TRIM, -100.0)),
    p!("ltft1", 0x07, "%", Formula::A(TRIM, -100.0)),
    p!("stft2", 0x08, "%", Formula::A(TRIM, -100.0)),
    p!("ltft2", 0x09, "%", Formula::A(TRIM, -100.0)),
    p!("map", 0x0B, "kPa", Formula::A(1.0, 0.0)),
    p!("rpm", 0x0C, "rpm", Formula::Ab(0.25, 0.0)),
    p!("speed", 0x0D, "km/h", Formula::A(1.0, 0.0)),
    p!("timing", 0x0E, "°", Formula::A(0.5, -64.0)),
    p!("iat", 0x0F, "°C", Formula::A(1.0, -40.0)),
    p!("maf", 0x10, "g/s", Formula::Ab(0.01, 0.0)),
    p!("tps", 0x11, "%", Formula::A(PCT, 0.0)),
    p!("runtime", 0x1F, "s", Formula::Ab(1.0, 0.0)),
    p!("mil_distance", 0x21, "km", Formula::Ab(1.0, 0.0)),
    p!("evap_purge", 0x2E, "%", Formula::A(PCT, 0.0)),
    p!("fuel_level", 0x2F, "%", Formula::A(PCT, 0.0)),
    p!("warmups", 0x30, "", Formula::A(1.0, 0.0)),
    p!("clear_distance", 0x31, "km", Formula::Ab(1.0, 0.0)),
    p!("baro", 0x33, "kPa", Formula::A(1.0, 0.0)),
    p!("cat_b1s1", 0x3C, "°C", Formula::Ab(0.1, -40.0)),
    p!("cat_b2s1", 0x3D, "°C", Formula::Ab(0.1, -40.0)),
    p!("cat_b1s2", 0x3E, "°C", Formula::Ab(0.1, -40.0)),
    p!("cat_b2s2", 0x3F, "°C", Formula::Ab(0.1, -40.0)),
    p!("module_voltage", 0x42, "V", Formula::Ab(0.001, 0.0)),
    p!("abs_load", 0x43, "%", Formula::Ab(PCT, 0.0)),
    p!("lambda_cmd", 0x44, "λ", Formula::Ab(1.0 / 32768.0, 0.0)),
    p!("rel_tps", 0x45, "%", Formula::A(PCT, 0.0)),
    p!("ambient", 0x46, "°C", Formula::A(1.0, -40.0)),
    p!("tps_b", 0x47, "%", Formula::A(PCT, 0.0)),
    p!("app_d", 0x49, "%", Formula::A(PCT, 0.0)),
    p!("app_e", 0x4A, "%", Formula::A(PCT, 0.0)),
    p!("throttle_cmd", 0x4C, "%", Formula::A(PCT, 0.0)),
];

/// Sensor positions of PIDs 14–1B: PID 13 means 2 banks × 4 sensors, PID 1D 4 banks × 2.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum O2Layout {
    TwoBanks,
    FourBanks,
}

const O2_IDS_13: [&str; 8] = [
    "o2_b1s1", "o2_b1s2", "o2_b1s3", "o2_b1s4", "o2_b2s1", "o2_b2s2", "o2_b2s3", "o2_b2s4",
];
const O2_IDS_1D: [&str; 8] = [
    "o2_b1s1", "o2_b1s2", "o2_b2s1", "o2_b2s2", "o2_b3s1", "o2_b3s2", "o2_b4s1", "o2_b4s2",
];
const TRIM_IDS_13: [&str; 8] = [
    "o2trim_b1s1",
    "o2trim_b1s2",
    "o2trim_b1s3",
    "o2trim_b1s4",
    "o2trim_b2s1",
    "o2trim_b2s2",
    "o2trim_b2s3",
    "o2trim_b2s4",
];
const TRIM_IDS_1D: [&str; 8] = [
    "o2trim_b1s1",
    "o2trim_b1s2",
    "o2trim_b2s1",
    "o2trim_b2s2",
    "o2trim_b3s1",
    "o2trim_b3s2",
    "o2trim_b4s1",
    "o2trim_b4s2",
];

/// O2 sensor parameters (PIDs 14–1B): voltage `A / 200` V and short-term trim `(B − 128) × 100/128`
/// % (`B = FF`: the sensor is not used for trim).
pub fn o2_params(layout: O2Layout) -> Vec<Param> {
    let (v, t) = match layout {
        O2Layout::TwoBanks => (O2_IDS_13, TRIM_IDS_13),
        O2Layout::FourBanks => (O2_IDS_1D, TRIM_IDS_1D),
    };
    (0..8u8)
        .flat_map(|i| {
            [
                Param {
                    id: v[i as usize],
                    pid: 0x14 + i,
                    unit: "V",
                    formula: Formula::A(0.005, 0.0),
                },
                Param {
                    id: t[i as usize],
                    pid: 0x14 + i,
                    unit: "%",
                    formula: Formula::B(TRIM, -100.0),
                },
            ]
        })
        .collect()
}

impl Param {
    /// Bytes of the answer this parameter needs.
    pub fn bytes(&self) -> usize {
        match self.formula {
            Formula::A(..) | Formula::RawA => 1,
            Formula::B(..) | Formula::Ab(..) | Formula::RawB => 2,
        }
    }

    /// Converts the data bytes of an answer (after `41 pid`). `None` when the answer is too short
    /// or the value is marked as unused (O2 trim `FF`).
    pub fn decode(&self, data: &[u8]) -> Option<f64> {
        let a = *data.first()? as f64;
        match self.formula {
            Formula::A(k, b) => Some(a * k + b),
            Formula::RawA => Some(a),
            Formula::B(k, b) => {
                let raw = *data.get(1)?;
                if self.unit == "%" && self.id.starts_with("o2trim") && raw == 0xFF {
                    return None;
                }
                Some(raw as f64 * k + b)
            }
            Formula::RawB => data.get(1).map(|&b| b as f64),
            Formula::Ab(k, b) => Some((a * 256.0 + *data.get(1)? as f64) * k + b),
        }
    }
}

/// All parameters for an ECU with this O2 layout.
pub fn all_params(layout: O2Layout) -> Vec<Param> {
    let mut v: Vec<Param> = PARAMS.to_vec();
    v.extend(o2_params(layout));
    v.sort_by_key(|p| p.pid);
    v
}

/// The parameters carried by one PID.
pub fn params_of(pid: u8, layout: O2Layout) -> Vec<Param> {
    all_params(layout).into_iter().filter(|p| p.pid == pid).collect()
}

/// Data bytes of a mode 01 / 02 PID (SAE J1979), where this program knows them. Needed to find
/// the end of an ISO 9141-2 answer, which has no length byte (K-7).
pub fn pid_len(pid: u8) -> Option<usize> {
    Some(match pid {
        p if p % 0x20 == 0 => 4,
        0x01 | 0x41 => 4,
        0x02 | 0x03 => 2,
        0x04..=0x0B | 0x0D | 0x0E | 0x0F | 0x11 | 0x12 | 0x13 | 0x1C | 0x1D | 0x1E => 1,
        0x0C | 0x10 | 0x14..=0x1B | 0x1F | 0x21 | 0x22 | 0x23 | 0x31 => 2,
        0x2C..=0x30 | 0x33 | 0x45..=0x4C => 1,
        0x3C..=0x3F | 0x42 | 0x43 | 0x44 => 2,
        _ => return None,
    })
}

/// Number of data bytes in an answer, from its first bytes (`None`: not known yet or unknown).
/// ISO 9141-2 OBD answers (SAE J1979): `41 pid` and the PID bytes; `42 pid frame` and the PID
/// bytes; `43`/`47` and 6 bytes (three codes, padded); `46 tid` (mode 06, see below);
/// `49 00|02|04|06 n` and 4 bytes; `7F sid code`.
pub fn answer_len(data: &[u8]) -> Option<usize> {
    match *data {
        [0x7F, ..] => Some(3),
        [0x41, pid, ..] => pid_len(pid).map(|n| 2 + n),
        [0x42, pid, ..] => pid_len(pid).map(|n| 3 + n),
        [0x43, ..] | [0x47, ..] => Some(7),
        [0x44, ..] => Some(1),
        // Mode 06 on the K-line: always `46 tid cid` + 4 bytes — test value and limit, or for
        // `00`/`20`/… a CID byte (`FF` on the FX35, 2026-12-04) and the 4 bitmap bytes.
        [0x46, ..] => Some(7),
        [0x49, 0x00 | 0x02 | 0x04 | 0x06, ..] => Some(7),
        _ => None,
    }
}

/// Values that change slowly (temperatures, long-term trims, status, counters): polled less often
/// than the rest during live data (L-1).
pub fn is_slow(pid: u8) -> bool {
    matches!(
        pid,
        0x01 | 0x03
            | 0x05
            | 0x07
            | 0x09
            | 0x0F
            | 0x13
            | 0x1C
            | 0x1D
            | 0x1F
            | 0x21
            | 0x2F
            | 0x30
            | 0x31
            | 0x33
            | 0x3C..=0x3F | 0x42 | 0x46
    )
}

/// Fast PIDs taken between two slow ones during live data (L-1).
pub const FAST_PER_SLOW: usize = 4;

/// Order in which live data polls `pids`: the fast ones in turn, with one slow PID after every
/// [`FAST_PER_SLOW`] fast ones, so a lambda sensor is not read as rarely as the coolant
/// temperature. One pass of the returned list reads every PID at least once (L-1).
pub fn live_schedule(pids: &[u8]) -> Vec<u8> {
    let (slow, fast): (Vec<u8>, Vec<u8>) = pids.iter().partition(|&&p| is_slow(p));
    if slow.is_empty() || fast.is_empty() {
        return pids.to_vec();
    }
    let mut out = Vec::new();
    let mut f = 0;
    for &s in &slow {
        for _ in 0..FAST_PER_SLOW {
            out.push(fast[f % fast.len()]);
            f += 1;
        }
        out.push(s);
    }
    // Finish the round of fast PIDs so every one appears.
    while f % fast.len() != 0 || f < fast.len() {
        out.push(fast[f % fast.len()]);
        f += 1;
    }
    out
}

/// Decodes a "supported PIDs" answer (`00`, `20`, `40`, …): bit 7 of the first byte is PID base+1.
pub fn supported_from_bitmap(base: u8, data: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    for (i, byte) in data.iter().take(4).enumerate() {
        for bit in 0..8 {
            if byte & (0x80 >> bit) != 0 {
                out.push(base.wrapping_add((i * 8 + bit + 1) as u8));
            }
        }
    }
    out
}

/// Monitor status since codes were cleared (PID 01), spark-ignition engines (SAE J1979).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Readiness {
    pub mil: bool,
    pub dtc_count: u8,
    pub compression_ignition: bool,
    pub monitors: Vec<Monitor>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Monitor {
    /// `misfire`, `fuel`, `components`, `catalyst`, `heated_catalyst`, `evap`, `secondary_air`,
    /// `ac_refrigerant`, `o2_sensor`, `o2_heater`, `egr`.
    pub id: &'static str,
    /// Runs all the time (misfire, fuel system, components) rather than once per drive.
    pub continuous: bool,
    pub supported: bool,
    /// Supported and finished since the codes were last cleared.
    pub complete: bool,
}

const CONTINUOUS: [&str; 3] = ["misfire", "fuel", "components"];
const SPARK: [&str; 8] = [
    "catalyst",
    "heated_catalyst",
    "evap",
    "secondary_air",
    "ac_refrigerant",
    "o2_sensor",
    "o2_heater",
    "egr",
];

/// Decodes PID 01 (`A B C D`). For a compression-ignition engine bytes C/D mean other monitors;
/// they are then not listed (this program is for petrol engines; the flag is shown).
pub fn readiness(data: &[u8]) -> Option<Readiness> {
    let &[a, b, c, d] = data.get(..4)? else {
        return None;
    };
    let compression_ignition = b & 0x08 != 0;
    let mut monitors: Vec<Monitor> = CONTINUOUS
        .iter()
        .enumerate()
        .map(|(i, id)| {
            let supported = b & (1 << i) != 0;
            Monitor {
                id,
                continuous: true,
                supported,
                complete: supported && b & (0x10 << i) == 0,
            }
        })
        .collect();
    if !compression_ignition {
        monitors.extend(SPARK.iter().enumerate().map(|(i, id)| {
            let supported = c & (1 << i) != 0;
            Monitor {
                id,
                continuous: false,
                supported,
                complete: supported && d & (1 << i) == 0,
            }
        }));
    }
    Some(Readiness {
        mil: a & 0x80 != 0,
        dtc_count: a & 0x7F,
        compression_ignition,
        monitors,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn param(id: &str) -> Param {
        *all_params(O2Layout::TwoBanks)
            .iter()
            .find(|p| p.id == id)
            .expect("param")
    }

    fn close(v: Option<f64>, want: f64) {
        let v = v.expect("value");
        assert!((v - want).abs() < 1e-9, "{v} ≠ {want}");
    }

    #[test]
    fn conversions() {
        close(param("rpm").decode(&[0x0B, 0xB8]), 750.0);
        close(param("ect").decode(&[0x7B]), 83.0);
        close(param("stft1").decode(&[0x80]), 0.0);
        close(param("stft1").decode(&[0x8A]), 7.8125);
        close(param("timing").decode(&[0x94]), 10.0);
        close(param("maf").decode(&[0x01, 0x2C]), 3.0);
        close(param("o2_b1s1").decode(&[0x5A, 0x80]), 0.45);
        assert_eq!(param("o2trim_b1s1").decode(&[0x5A, 0xFF]), None);
        close(param("load").decode(&[0xFF]), 100.0);
        close(param("module_voltage").decode(&[0x36, 0xB0]), 14.0);
    }

    #[test]
    fn o2_names_follow_the_layout() {
        let two: Vec<_> = o2_params(O2Layout::TwoBanks)
            .iter()
            .map(|p| (p.pid, p.id))
            .collect();
        assert!(two.contains(&(0x18, "o2_b2s1")));
        let four: Vec<_> = o2_params(O2Layout::FourBanks)
            .iter()
            .map(|p| (p.pid, p.id))
            .collect();
        assert!(four.contains(&(0x16, "o2_b2s1")));
    }

    #[test]
    fn live_schedule_reads_fast_values_more_often() {
        // rpm, MAF, O2 B1S1 fast; coolant and LTFT slow.
        let s = live_schedule(&[0x05, 0x0C, 0x10, 0x14, 0x07]);
        let count = |p: u8| s.iter().filter(|&&x| x == p).count();
        assert_eq!(count(0x05), 1);
        assert_eq!(count(0x07), 1);
        assert!(count(0x0C) >= 2 && count(0x14) >= 2);
        // Never two slow PIDs in a row.
        assert!(s.windows(2).all(|w| !(is_slow(w[0]) && is_slow(w[1]))));
        // Only fast or only slow: as given.
        assert_eq!(live_schedule(&[0x0C, 0x10]), vec![0x0C, 0x10]);
        assert_eq!(live_schedule(&[0x05]), vec![0x05]);
    }

    #[test]
    fn bitmap() {
        // BE 1F A8 13: the SAE J1979 example answer to 01 00.
        let s = supported_from_bitmap(0x00, &[0xBE, 0x1F, 0xA8, 0x13]);
        assert_eq!(
            s,
            vec![
                0x01, 0x03, 0x04, 0x05, 0x06, 0x07, 0x0C, 0x0D, 0x0E, 0x0F, 0x10, 0x11, 0x13, 0x15, 0x1C,
                0x1F, 0x20
            ]
        );
    }

    #[test]
    fn monitor_status() {
        // MIL on, 2 codes; misfire/fuel/components supported, components incomplete; catalyst,
        // EVAP, O2, O2 heater supported, EVAP incomplete.
        let r = readiness(&[0x82, 0x47, 0x65, 0x04]).expect("decoded");
        assert!(r.mil);
        assert_eq!(r.dtc_count, 2);
        let m = |id: &str| r.monitors.iter().find(|m| m.id == id).expect("monitor").clone();
        assert!(m("misfire").complete);
        assert!(!m("components").complete && m("components").supported);
        assert!(m("evap").supported && !m("evap").complete);
        assert!(m("catalyst").complete);
        assert!(!m("egr").supported);
    }
}
