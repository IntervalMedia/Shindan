//! Data recorded on real cars (`fixtures/`).

use obd::recording;

const FX35_IDLE: &str = include_str!("../../../fixtures/fx35/2026-12-02/idle.shrec");

#[test]
fn fx35_idle_recording_loads() {
    let r = recording::load(FX35_IDLE).expect("load");
    assert!(!r.cut_off);
    assert_eq!(r.skipped_lines, 0);
    assert_eq!(r.header.protocol, "iso9141");
    assert_eq!(r.header.ecu, Some(0x10));
    let series = |id: &str| {
        r.series
            .iter()
            .find(|s| s.id == id)
            .unwrap_or_else(|| panic!("{id}"))
    };
    // 0BB8 → 750 rpm; 6A → 66 °C; 0226 → 5.50 g/s.
    assert_eq!(series("rpm").v[0], 750.0);
    assert_eq!(series("ect").v[0], 66.0);
    assert!((series("maf").v[0] - 5.50).abs() < 1e-9);
    // Fuel system: closed loop on both banks (02 02).
    assert_eq!(series("fuel_sys1").v[0], 2.0);
    assert_eq!(series("fuel_sys2").v[0], 2.0);
    // O2 sensor 2 is not used for trim (B = FF).
    assert!(r.series.iter().all(|s| s.id != "o2trim_b1s2"));
}
