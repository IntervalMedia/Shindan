//! The client against the simulated ECU: every rule of docs/protocol.md has a test here.

use std::collections::BTreeSet;
use std::time::Duration;

use kline::frame::{iso9141_request, kwp_request};
use kline::trace::TraceLink;
use kline::{Error, Protocol, Timing, Wake};
use obd::request::is_allowed;
use obd::{Client, Dtc, SimConfig, SimEcu};

const ALL: [Protocol; 3] = [Protocol::Kwp2000Fast, Protocol::Kwp2000Slow, Protocol::Iso9141];

fn connect(cfg: SimConfig, wake: Wake) -> Client<SimEcu> {
    let (client, _) = Client::connect(SimEcu::new(cfg), &ALL, wake, Timing::default()).expect("connect");
    client
}

#[test]
fn fast_init_with_break() {
    let (client, s) = Client::connect(SimEcu::demo(), &ALL, Wake::Break, Timing::default()).expect("connect");
    assert_eq!(s.protocol, Protocol::Kwp2000Fast);
    assert_eq!(s.key_bytes, [0xE9, 0x8F]);
    assert_eq!(s.ecu, Some(0x10));
    assert!(s.echo, "a K-K-L cable echoes");
    assert_eq!(client.session(), Some(&s));
}

#[test]
fn fast_init_with_zero_byte() {
    let (_, s) = Client::connect(SimEcu::demo(), &ALL, Wake::ZeroByte, Timing::default()).expect("connect");
    assert_eq!(s.protocol, Protocol::Kwp2000Fast);
}

#[test]
fn cable_without_echo() {
    let cfg = SimConfig {
        echo: false,
        ..SimConfig::demo()
    };
    let (mut client, s) =
        Client::connect(SimEcu::new(cfg), &ALL, Wake::Break, Timing::default()).expect("connect");
    assert!(!s.echo);
    assert_eq!(client.current(0x0C).expect("rpm").len(), 1);
}

#[test]
fn wrong_wake_up_timing_is_not_answered() {
    let timing = Timing {
        wake_low: Duration::from_millis(15),
        ..Timing::default()
    };
    let r = Client::connect(SimEcu::demo(), &[Protocol::Kwp2000Fast], Wake::Break, timing);
    match r {
        // The cable still echoed: the report says so, which points at the wake-up, not the wiring.
        Err(Error::NoAnswer(heard)) => assert_eq!(heard, vec!["fast init: only the cable's echo came back"]),
        other => panic!("{:?}", other.err()),
    }
}

#[test]
fn iso9141_after_fast_init_fails() {
    let (mut client, s) = Client::connect(
        SimEcu::new(SimConfig::iso9141()),
        &ALL,
        Wake::Break,
        Timing::default(),
    )
    .expect("connect");
    assert_eq!(s.protocol, Protocol::Iso9141);
    assert_eq!(s.key_bytes, [0x08, 0x08]);
    assert!(s.echo);
    let rpm = client.current(0x0C).expect("rpm");
    assert_eq!(rpm.len(), 1);
    assert_eq!(rpm[0].ecu, Some(0x10));
    // Three codes per message, two messages would be needed for more: here two stored codes.
    let stored = client.dtcs(false).expect("codes");
    assert_eq!(stored[&Some(0x10)], vec![Dtc(0x0455), Dtc(0x0174)]);
}

#[test]
fn kwp_after_5_baud_init() {
    let (mut client, s) = Client::connect(
        SimEcu::new(SimConfig::kwp_slow()),
        &ALL,
        Wake::Break,
        Timing::default(),
    )
    .expect("connect");
    assert_eq!(s.protocol, Protocol::Kwp2000Slow);
    assert_eq!(client.current(0x05).expect("ect").len(), 1);
}

#[test]
fn silent_ecu_is_no_answer() {
    let mut sim = SimEcu::demo();
    sim.faults.silent = true;
    let r = Client::connect(sim, &ALL, Wake::Break, Timing::default());
    match r {
        Err(Error::NoAnswer(heard)) => assert_eq!(
            heard,
            vec![
                "fast init: only the cable's echo came back",
                "5-baud init: no sync byte after the address"
            ]
        ),
        other => panic!("{:?}", other.err()),
    }
}

#[test]
fn supported_pids_walk_the_ranges() {
    let mut client = connect(SimConfig::demo(), Wake::Break);
    let s = client.supported(0x01).expect("supported");
    assert_eq!(s[&Some(0x10)], SimConfig::demo().supported);
}

#[test]
fn codes_readiness_freeze_frame_and_ids() {
    let mut client = connect(SimConfig::demo(), Wake::Break);
    assert_eq!(
        client.dtcs(false).expect("stored")[&Some(0x10)],
        vec![Dtc(0x0455), Dtc(0x0174)]
    );
    assert_eq!(
        client.dtcs(true).expect("pending")[&Some(0x10)],
        vec![Dtc(0x0456)]
    );

    let r = client.readiness().expect("readiness");
    assert_eq!(r.len(), 1);
    let (_, r) = &r[0];
    assert!(r.mil);
    assert_eq!(r.dtc_count, 2);
    let evap = r.monitors.iter().find(|m| m.id == "evap").expect("evap");
    assert!(evap.supported && !evap.complete);

    let ff = client.freeze_frame().expect("freeze frame");
    assert_eq!(ff.len(), 1);
    assert_eq!(ff[0].dtc, Some(Dtc(0x0174)));
    assert_eq!(ff[0].values[&0x0C], vec![0x27, 0x10]);

    assert_eq!(
        client.vehicle_info_supported().expect("09 00"),
        BTreeSet::from([1, 2, 3, 4])
    );
    assert_eq!(
        client.vehicle_info_text(0x02).expect("vin")[&Some(0x10)],
        "JNRAS08U00X000000"
    );
    assert_eq!(
        client.vehicle_info_text(0x04).expect("calid")[&Some(0x10)],
        "SIMULATOR-0001"
    );
}

#[test]
fn no_codes_is_an_empty_list() {
    let cfg = SimConfig {
        stored: vec![],
        pending: vec![],
        freeze_dtc: None,
        ..SimConfig::demo()
    };
    let mut client = connect(cfg, Wake::Break);
    assert!(client.dtcs(false).expect("stored")[&Some(0x10)].is_empty());
    assert!(client.freeze_frame().expect("ff").is_empty());
}

#[test]
fn garbled_answer_is_retried_once() {
    let mut client = connect(SimConfig::demo(), Wake::Break);
    client.link_mut().faults.bad_checksum = true;
    assert_eq!(client.current(0x0C).expect("retried").len(), 1);
    client.link_mut().faults.drop_byte = true;
    assert_eq!(client.current(0x0C).expect("retried").len(), 1);
}

#[test]
fn session_ends_after_5_s_without_requests() {
    let mut client = connect(SimConfig::demo(), Wake::Break);
    assert_eq!(client.current(0x0C).expect("rpm").len(), 1);
    kline::Link::sleep(client.link_mut(), Duration::from_secs(6));
    assert!(client.current(0x0C).expect("no answer").is_empty());
}

/// Every request the program makes, in every protocol.
fn full_scan(client: &mut Client<SimEcu>) {
    let supported = client.supported(0x01).expect("supported");
    for pids in supported.values() {
        for &pid in pids {
            client.current(pid).expect("pid");
        }
    }
    client.readiness().expect("readiness");
    client.dtcs(false).expect("stored");
    client.dtcs(true).expect("pending");
    client.freeze_frame().expect("freeze frame");
    client.vehicle_info_supported().expect("09 00");
    client.vehicle_info_text(0x02).expect("vin");
    client.vehicle_info_text(0x04).expect("calid");
}

#[test]
fn only_allowed_requests_reach_the_wire() {
    for (cfg, order) in [
        (SimConfig::demo(), vec![Protocol::Kwp2000Fast]),
        (SimConfig::kwp_slow(), vec![Protocol::Kwp2000Slow]),
        (SimConfig::iso9141(), vec![Protocol::Iso9141]),
    ] {
        let protocol = cfg.protocol;
        let kb2 = cfg.key_bytes[1];
        let (mut client, _) =
            Client::connect(SimEcu::new(cfg), &order, Wake::Break, Timing::default()).expect("connect");
        full_scan(&mut client);
        let sim = client.into_link();
        assert!(sim.received.len() > 20, "{protocol:?}: scan too short");
        for p in &sim.received {
            assert!(is_allowed(p), "{protocol:?}: sent {p:02X?}");
        }
        // Nothing else went out: the bytes on the line are exactly these messages (plus the
        // inverted key byte of the 5-baud init).
        let mut expected = Vec::new();
        if protocol != Protocol::Kwp2000Fast {
            expected.push(!kb2);
        }
        for p in &sim.received {
            expected.extend(match protocol {
                Protocol::Iso9141 => iso9141_request(p),
                _ => kwp_request(p),
            });
        }
        assert_eq!(sim.wire, expected, "{protocol:?}");
    }
}

#[test]
fn exchange_log() {
    let mut log = Vec::new();
    {
        let link = TraceLink::new(SimEcu::demo(), &mut log);
        let (mut client, _) = Client::connect(link, &ALL, Wake::Break, Timing::default()).expect("connect");
        client.current(0x0C).expect("rpm");
    }
    let text = String::from_utf8(log).expect("utf8");
    assert!(text.contains("break on"), "{text}");
    assert!(text.contains("→ C1 33 F1 81 66"), "{text}");
    // The simulator answers without real pauses, so the echo and the answer share a line.
    assert!(text.contains("83 F1 10 C1 E9 8F"), "{text}");
    assert!(text.contains("→ C2 33 F1 01 0C F3"), "{text}");
    assert!(text.lines().all(|l| l.starts_with('+')), "{text}");
}

#[test]
fn iso9141_messages_are_split_by_silence() {
    // Four codes need two answer messages; ISO 9141-2 has no length byte (K-7).
    let cfg = SimConfig {
        stored: vec![0x0455, 0x0174, 0x0171, 0x0300],
        ..SimConfig::iso9141()
    };
    let mut client = connect(cfg, Wake::Break);
    assert_eq!(
        client.dtcs(false).expect("codes")[&Some(0x10)],
        vec![Dtc(0x0455), Dtc(0x0174), Dtc(0x0171), Dtc(0x0300)]
    );
}

#[test]
fn several_codes_over_kwp() {
    let cfg = SimConfig {
        stored: vec![0x0455, 0x0174, 0x0171, 0x0300],
        ..SimConfig::demo()
    };
    let mut client = connect(cfg, Wake::ZeroByte);
    assert_eq!(client.dtcs(false).expect("codes")[&Some(0x10)].len(), 4);
}

#[test]
fn no_echo_and_no_answer_points_at_the_cable() {
    let mut sim = SimEcu::new(SimConfig {
        echo: false,
        ..SimConfig::demo()
    });
    sim.faults.silent = true;
    match Client::connect(sim, &[Protocol::Kwp2000Fast], Wake::Break, Timing::default()) {
        Err(e @ Error::NoAnswer(_)) => {
            assert_eq!(e.kind(), "no-answer");
            assert!(e.to_string().contains("not even the cable's echo"), "{e}");
        }
        other => panic!("{:?}", other.err()),
    }
}
