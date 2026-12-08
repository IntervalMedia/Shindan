//! The client against the simulated ECU: every rule of docs/protocol.md has a test here.

use std::collections::BTreeSet;
use std::time::Duration;

use kline::frame::{iso9141_request, kwp_request};
use kline::trace::TraceLink;
use kline::{Error, Protocol, Timing, Wake};
use obd::consult::{self, Reply};
use obd::request::is_allowed;
use obd::{Cleared, Client, Dtc, SimConfig, SimEcu};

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
        BTreeSet::from([1, 2, 3, 4, 5, 6])
    );
    assert_eq!(client.vin().expect("vin")[&Some(0x10)], "JNRAS08U00X000000");
    assert_eq!(
        client.calibration_ids().expect("calid")[&Some(0x10)],
        vec!["SIMULATOR-0001"]
    );
    assert_eq!(client.cvns().expect("cvn")[&Some(0x10)], vec!["1234ABCD"]);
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
    client.vin().expect("vin");
    client.calibration_ids().expect("calid");
    client.cvns().expect("cvn");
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
        client.test_results().expect("mode 06");
        // The one request that changes something: only after the user confirms (O-6).
        client.clear_codes().expect("clear");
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

// --- What the FX35 2003 showed on the first run (docs/DIARY.md) ---------------------

fn fx35() -> Client<SimEcu> {
    // A short end-of-message silence on purpose: answers must end by their known length (K-7),
    // not by a pause that USB delays can fake.
    let timing = Timing {
        iso9141_end: Duration::from_millis(5),
        ..Timing::default()
    };
    let (client, s) =
        Client::connect(SimEcu::new(SimConfig::fx35_2003()), &ALL, Wake::Break, timing).expect("connect");
    assert_eq!(s.protocol, Protocol::Iso9141);
    assert_eq!(s.key_bytes, [0x08, 0x08]);
    client
}

#[test]
fn fx35_load_answer_is_not_cut_short() {
    // `48 6B 10 41 04` adds up to its own last byte: the old end-of-message rule stopped there
    // whenever the ECU paused between bytes, and the rest (`4A 52`) became a "2 bytes" error.
    let mut client = fx35();
    for _ in 0..5 {
        let a = client.current(0x04).expect("load");
        assert_eq!(a.len(), 1);
        assert_eq!(a[0].data.len(), 1, "{:02X?}", a[0].data);
    }
    let sim = client.into_link();
    let sent = sim
        .received
        .iter()
        .filter(|p| p.as_slice() == [0x01, 0x04])
        .count();
    assert_eq!(sent, 5, "every request answered the first time");
}

#[test]
fn fx35_two_calibration_ids_and_no_vin() {
    let mut client = fx35();
    assert_eq!(
        client.vehicle_info_supported().expect("09 00"),
        BTreeSet::from([3, 4])
    );
    assert_eq!(
        client.calibration_ids().expect("calid")[&Some(0x10)],
        vec!["1CG071", "RX1001"]
    );
}

#[test]
fn fx35_full_scan_has_no_errors() {
    let mut client = fx35();
    full_scan(&mut client);
    let r = client.readiness().expect("readiness");
    let (_, r) = &r[0];
    // As the ECU reports it (PID 01 = 02 06 64 20); see docs/protocol.md §9.
    assert!(!r.mil);
    assert_eq!(r.dtc_count, 2);
}

#[test]
fn never_talks_over_an_ecu_that_is_still_answering() {
    // The ECU stops for 150 ms inside an answer: the first exchange fails, and the retry must wait
    // until the line is quiet instead of colliding with the rest of the answer.
    let mut client = fx35();
    client.link_mut().faults.stall = true;
    let ids = client.calibration_ids().expect("retried");
    assert_eq!(ids[&Some(0x10)], vec!["1CG071", "RX1001"]);
    // The next request starts cleanly.
    assert!(client.dtcs(false).expect("codes")[&Some(0x10)].is_empty());
}

#[test]
fn single_answers_do_not_wait_for_more_ecus() {
    // On the FX35 one request took about 300 ms; 100 ms of it was waiting for a second ECU that
    // does not exist (K-12). The simulator reproduces those 300 ms without the early stop.
    let mut client = fx35();
    client.supported(0x01).expect("supported");
    let start = client.link_mut().now();
    for _ in 0..10 {
        assert_eq!(client.current(0x0C).expect("rpm").len(), 1);
    }
    let per_request = (client.link_mut().now() - start) / 10;
    assert!(per_request < Duration::from_millis(240), "{per_request:?}");
}

#[test]
fn link_comes_back_after_the_ecu_closed_the_session() {
    // The cable slipped out for longer than P3max: the ECU closed the session and stops answering
    // until it is woken again (K-13).
    let mut client = fx35();
    client.supported(0x01).expect("supported");
    kline::Link::sleep(client.link_mut(), Duration::from_secs(8));
    assert!(client.current(0x0C).expect("silent").is_empty());
    let s = client
        .reconnect(Protocol::Iso9141, Wake::Break, [0x08, 0x08], Some(0x10))
        .expect("reconnect");
    assert_eq!(s.protocol, Protocol::Iso9141);
    assert_eq!(client.current(0x0C).expect("rpm").len(), 1);
    // Another ECU (other key bytes) is refused.
    kline::Link::sleep(client.link_mut(), Duration::from_secs(8));
    assert!(client
        .reconnect(Protocol::Iso9141, Wake::Break, [0x94, 0x94], Some(0x10))
        .is_err());
}

#[test]
fn clearing_codes_clears_and_reports_each_ecu() {
    let mut client = connect(SimConfig::demo(), Wake::Break);
    assert_eq!(client.dtcs(false).expect("codes").values().flatten().count(), 2);
    assert_eq!(
        client.clear_codes().expect("clear"),
        vec![(Some(0x10), Cleared::Yes)]
    );
    assert_eq!(client.dtcs(false).expect("codes").values().flatten().count(), 0);
    assert!(client.dtcs(true).expect("pending").values().all(|c| c.is_empty()));
    // Readiness starts over: every supported monitor is incomplete again.
    let r = client.readiness().expect("readiness");
    assert!(!r[0].1.mil);

    // An ECU that refuses (engine running): the refusal comes back, nothing is cleared.
    let mut client = connect(
        SimConfig {
            refuse_clear: true,
            ..SimConfig::iso9141()
        },
        Wake::Break,
    );
    assert_eq!(
        client.clear_codes().expect("clear"),
        vec![(Some(0x10), Cleared::Refused(0x22))]
    );
    assert_eq!(client.dtcs(false).expect("codes").values().flatten().count(), 2);
}

#[test]
fn consult_probe_sends_only_its_list_and_obd_comes_back() {
    for cfg in [SimConfig::demo(), SimConfig::iso9141()] {
        let protocol = cfg.protocol;
        let kb = cfg.key_bytes;
        let (mut client, s) =
            Client::connect(SimEcu::new(cfg), &ALL, Wake::Break, Timing::default()).expect("connect");
        client.supported(0x01).expect("supported");
        let before = client.link_mut().received.len();
        let mut steps = 0;
        let probe = consult::probe_kind(
            client.bus_mut(),
            Wake::Break,
            consult::Kind::ShortFull,
            &mut |done, total| {
                steps = done;
                assert!(done <= total);
            },
        )
        .expect("probe");
        assert_eq!(probe.tester, Some(consult::TESTER), "{protocol:?}");
        assert_eq!(probe.ecu_id().as_deref(), Some("1CG071"));
        assert_eq!(
            probe.local_ids().iter().map(|(id, _)| *id).collect::<Vec<_>>(),
            vec![0x01, 0x02, 0x10]
        );
        assert_eq!(steps, probe.entries.len());
        assert_eq!(
            probe.entries.last().map(|e| &e.reply),
            Some(&Reply::Positive(vec![0xC2]))
        );
        assert!(
            probe.to_text().contains("21 10 04 01 -> 61 10"),
            "{}",
            probe.to_text()
        );
        assert!(
            probe
                .to_text()
                .contains("21 00 … 21 FF -> 7F 21 12 (refused) (×256)"),
            "{}",
            probe.to_text()
        );
        // Every byte of the probe is on the Consult II list, addressed to the ECM from FC.
        let sim = client.link_mut();
        let sent: Vec<Vec<u8>> = sim.received[before..].to_vec();
        assert_eq!(sent.len(), probe.entries.len() + 1);
        for p in &sent {
            assert!(consult::is_allowed(p), "{protocol:?}: sent {p:02X?}");
        }
        // The OBD session comes back the way it was opened.
        client
            .reconnect(s.protocol, Wake::Break, kb, Some(0x10))
            .expect("OBD again");
        assert_eq!(client.current(0x0C).expect("rpm").len(), 1);
    }
}

#[test]
fn consult_probe_reports_silence() {
    // The FX35 profile: nothing is known about Consult II, so the simulated ECM stays silent and
    // the probe says what each wake-up heard.
    let mut client = fx35();
    client.supported(0x01).expect("supported");
    let probe = consult::probe(client.bus_mut(), Wake::Break, &mut |_, _| {}).expect("probe");
    assert_eq!(probe.tester, None);
    assert!(probe.entries.is_empty());
    assert_eq!(probe.no_answer.len(), 2, "{:?}", probe.no_answer);
    assert!(probe.to_text().starts_with("session: no answer"));
}

#[test]
fn ecu_id_as_the_fx35_ecm_sends_it() {
    // 2026-12-02, docs/DIARY.md: `1A 81 -> 5A 31 43 47 30 37 31`.
    let probe = consult::Probe {
        tester: Some(0xFC),
        key_bytes: Some([0x5D, 0x8F]),
        no_answer: vec![],
        entries: vec![consult::Entry {
            request: vec![0x1A, 0x81],
            reply: Reply::Positive(vec![0x5A, 0x31, 0x43, 0x47, 0x30, 0x37, 0x31]),
        }],
        end: consult::End::Complete,
        restarts: vec![],
        listed: vec![],
        ecu: consult::ECM,
    };
    assert_eq!(probe.ecu_id().as_deref(), Some("1CG071"));
}

#[test]
fn bitmap_probe_reads_only_what_the_bitmaps_list() {
    let (mut client, _) =
        Client::connect(SimEcu::demo(), &ALL, Wake::Break, Timing::default()).expect("connect");
    let before = client.link_mut().received.len();
    let mut last = (0, 0);
    let probe = consult::probe_kind(
        client.bus_mut(),
        Wake::Break,
        consult::Kind::Bitmaps,
        &mut |d, t| last = (d, t),
    )
    .expect("probe");
    assert_eq!(last.0, last.1);
    assert_eq!(probe.end, consult::End::Complete);
    assert_eq!(probe.listed, vec![0x1101, 0x130D]);
    assert_eq!(probe.cids(), vec![0x1101, 0x130D]);
    let sent = &client.link_mut().received[before..];
    assert!(sent.iter().all(|p| consult::is_allowed(p)));
    let cids: Vec<u16> = sent
        .iter()
        .filter_map(|p| match p[..] {
            [0x22, hi, lo, 0x04, 0x01] => Some(u16::from(hi) << 8 | u16::from(lo)),
            _ => None,
        })
        .collect();
    // The six bitmaps, then each listed CID three times; nothing else.
    for c in &cids {
        assert!(
            consult::BITMAP_BASES.contains(c) || [0x1101, 0x130D].contains(c),
            "asked {c:04X}"
        );
    }
    assert_eq!(cids.iter().filter(|&&c| c == 0x1101).count(), 3);
    assert_eq!(cids.iter().filter(|&&c| c == 0x1500).count(), 1);
    assert!(!sent
        .iter()
        .any(|p| p[0] == 0xAC || (p[0] == 0x22 && p.len() == 3)));
    let text = probe.to_text();
    assert!(text.contains("22 11 00 04 01 -> 62 11 00 80 00 00 00"), "{text}");
    assert!(text.contains("listed in the bitmaps (2): 1101 130D"), "{text}");
}

#[test]
fn probe_stops_at_the_first_silence_and_sends_nothing_more() {
    let mut cfg = SimConfig::demo();
    let c = cfg.consult.as_mut().expect("consult");
    c.cids.insert(0x1105);
    c.restarts_at = Some(0x1105);
    let (mut client, _) =
        Client::connect(SimEcu::new(cfg), &ALL, Wake::Break, Timing::default()).expect("connect");
    let before = client.link_mut().received.len();
    let probe = consult::probe_with(
        client.bus_mut(),
        Wake::Break,
        consult::Kind::Bitmaps,
        &mut |_, _| {},
        &|| false,
    )
    .expect("probe");
    assert!(matches!(probe.end, consult::End::EcuSilent(_)));
    assert_eq!(probe.restarts, vec![0x1105]);
    let sent = &client.link_mut().received[before..];
    let last = sent.last().expect("sent");
    assert_eq!(
        last[..],
        [0x22, 0x11, 0x05, 0x04, 0x01],
        "nothing after the silent request, not even 82"
    );
    assert!(
        probe.to_text().contains("no valid answer to CID 1105"),
        "{}",
        probe.to_text()
    );
}

#[test]
fn the_short_probe_asks_only_the_id_and_six_local_ids() {
    let (mut client, _) =
        Client::connect(SimEcu::demo(), &ALL, Wake::Break, Timing::default()).expect("connect");
    let before = client.link_mut().received.len();
    let probe = consult::probe(client.bus_mut(), Wake::Break, &mut |_, _| {}).expect("probe");
    assert_eq!(probe.end, consult::End::Complete);
    let asked: Vec<Vec<u8>> = probe.entries.iter().map(|e| e.request.clone()).collect();
    let mut want = vec![vec![0x1A, 0x81]];
    want.extend((0x00..=0x05).map(|i| vec![0x21, i, 0x04, 0x01]));
    want.push(vec![0x82]);
    assert_eq!(asked, want);
    let _ = before;
}

#[test]
fn tcm_probe_asks_address_18_and_only_its_list() {
    let mut cfg = SimConfig::demo();
    cfg.consult.as_mut().expect("consult").address = Some(consult::TCM);
    let (mut client, _) =
        Client::connect(SimEcu::new(cfg), &ALL, Wake::Break, Timing::default()).expect("connect");
    let before = client.link_mut().received.len();
    let probe = consult::probe_kind(
        client.bus_mut(),
        Wake::Break,
        consult::Kind::Unit(consult::TCM, true),
        &mut |_, _| {},
    )
    .expect("probe");
    assert_eq!(probe.ecu, consult::TCM);
    assert_eq!(probe.tester, Some(0xFC));
    assert_eq!(probe.listed, vec![0x1101, 0x130D]);
    assert_eq!(probe.cids(), vec![0x1101, 0x130D]);
    assert!(probe.to_text().starts_with("session: ECU 18"));
    let sent = &client.link_mut().received[before..];
    assert!(sent.iter().all(|p| consult::is_allowed_unit(p)), "{sent:02X?}");
    assert!(!sent.iter().any(|p| p[..] == [0x22, 0x14, 0x00, 0x04, 0x01]));
}

#[test]
fn abs_and_awd_probes_ask_their_own_address() {
    for unit in [consult::ABS, consult::AWD] {
        let mut cfg = SimConfig::demo();
        cfg.consult.as_mut().expect("consult").address = Some(unit);
        let (mut client, _) =
            Client::connect(SimEcu::new(cfg), &ALL, Wake::Break, Timing::default()).expect("connect");
        let before = client.link_mut().received.len();
        let probe = consult::probe_kind(
            client.bus_mut(),
            Wake::Break,
            consult::Kind::Unit(unit, false),
            &mut |_, _| {},
        )
        .expect("probe");
        assert_eq!(probe.ecu, unit);
        assert_eq!(probe.listed, vec![0x1101, 0x130D]);
        assert!(client.link_mut().received[before..]
            .iter()
            .all(|p| consult::is_allowed_unit(p)));
    }
}

#[test]
fn consult_live_refuses_an_unverified_ecu() {
    let mut cfg = SimConfig::demo();
    cfg.consult.as_mut().expect("consult").ecu_id = "OTHER".into();
    let (mut client, _) =
        Client::connect(SimEcu::new(cfg), &ALL, Wake::Break, Timing::default()).expect("connect");
    let before = client.link_mut().received.len();
    assert!(consult::open_live(client.bus_mut(), Wake::Break, consult::ECM).is_err());
    let sent = &client.link_mut().received[before..];
    assert!(!sent.iter().any(|p| p[0] == 0x22), "no data request: {sent:02X?}");
}

#[test]
fn a_reply_must_answer_its_request() {
    use consult::{check, Reply};
    assert!(matches!(
        check(&[0x22, 0x11, 0x01, 0x04, 0x01], vec![0x62, 0x11, 0x01, 0x80]),
        Reply::Positive(_)
    ));
    assert!(matches!(
        check(&[0x22, 0x11, 0x01, 0x04, 0x01], vec![0x62, 0x11, 0x02, 0x80]),
        Reply::Failed(_)
    ));
    assert!(matches!(
        check(&[0x22, 0x11, 0x01, 0x04, 0x01], vec![0x61, 0x11, 0x01, 0x80]),
        Reply::Failed(_)
    ));
    assert!(matches!(
        check(&[0x22, 0x11, 0x01, 0x04, 0x01], vec![0x62, 0x11]),
        Reply::Failed(_)
    ));
    assert!(matches!(
        check(&[0x22, 0x11, 0x01, 0x04, 0x01], vec![0x7F, 0x22, 0x12]),
        Reply::Negative(0x12)
    ));
    assert!(matches!(
        check(&[0x22, 0x11, 0x01, 0x04, 0x01], vec![0x7F, 0x21, 0x12]),
        Reply::Failed(_)
    ));
    assert!(matches!(
        check(&[0x1A, 0x81], vec![0x5A, 0x31]),
        Reply::Positive(_)
    ));
    assert!(matches!(
        check(&[0x21, 0x05, 0x04, 0x01], vec![0x61, 0x05, 1, 2]),
        Reply::Positive(_)
    ));
    assert!(matches!(
        check(&[0x21, 0x05, 0x04, 0x01], vec![0x61, 0x06, 1, 2]),
        Reply::Failed(_)
    ));
}

#[test]
fn a_unit_probe_outside_research_reads_bitmaps_only() {
    let mut cfg = SimConfig::demo();
    cfg.consult.as_mut().expect("consult").address = Some(consult::TCM);
    let (mut client, _) =
        Client::connect(SimEcu::new(cfg), &ALL, Wake::Break, Timing::default()).expect("connect");
    let probe = consult::probe_kind(
        client.bus_mut(),
        Wake::Break,
        consult::Kind::Unit(consult::TCM, false),
        &mut |_, _| {},
    )
    .expect("probe");
    assert_eq!(probe.listed, vec![0x1101, 0x130D]);
    assert!(probe.cids().is_empty(), "nothing listed was read");
}

#[test]
fn a_probe_refuses_an_address_that_is_not_a_unit() {
    let (mut client, _) =
        Client::connect(SimEcu::demo(), &ALL, Wake::Break, Timing::default()).expect("connect");
    assert!(consult::probe_kind(
        client.bus_mut(),
        Wake::Break,
        consult::Kind::Unit(0x33, false),
        &mut |_, _| {}
    )
    .is_err());
}

#[test]
fn tcm_probe_on_an_ecu_without_tcm_hears_nothing() {
    let (mut client, _) =
        Client::connect(SimEcu::demo(), &ALL, Wake::Break, Timing::default()).expect("connect");
    let probe = consult::probe_kind(
        client.bus_mut(),
        Wake::Break,
        consult::Kind::Unit(consult::TCM, false),
        &mut |_, _| {},
    )
    .expect("probe");
    assert_eq!(probe.tester, None);
    assert!(probe.entries.is_empty());
}

#[test]
fn tcm_probe_stops_at_the_first_silence() {
    let mut cfg = SimConfig::demo();
    let c = cfg.consult.as_mut().expect("consult");
    c.address = Some(consult::TCM);
    c.cids.insert(0x1105);
    c.restarts_at = Some(0x1105);
    let (mut client, _) =
        Client::connect(SimEcu::new(cfg), &ALL, Wake::Break, Timing::default()).expect("connect");
    let probe = consult::probe_kind(
        client.bus_mut(),
        Wake::Break,
        consult::Kind::Unit(consult::TCM, true),
        &mut |_, _| {},
    )
    .expect("probe");
    assert_eq!(
        probe.restarts,
        vec![0x1105],
        "the suspect is recorded, nothing is gone past"
    );
    assert!(matches!(probe.end, consult::End::EcuSilent(_)));
}

#[test]
fn listed_cids_that_restart_the_ecu_are_not_asked() {
    let mut cfg = SimConfig::demo();
    cfg.consult.as_mut().expect("consult").cids.insert(0x12DF);
    let (mut client, _) =
        Client::connect(SimEcu::new(cfg), &ALL, Wake::Break, Timing::default()).expect("connect");
    let probe = consult::probe_kind(
        client.bus_mut(),
        Wake::Break,
        consult::Kind::Bitmaps,
        &mut |_, _| {},
    )
    .expect("probe");
    assert!(probe.listed.contains(&0x12DF));
    assert!(probe.restarts.is_empty());
    assert!(!probe
        .entries
        .iter()
        .any(|e| e.request == [0x22, 0x12, 0xDF, 0x04, 0x01]));
}

#[test]
fn probe_stops_from_the_program_and_ends_the_session() {
    let (mut client, _) =
        Client::connect(SimEcu::demo(), &ALL, Wake::Break, Timing::default()).expect("connect");
    let asked = std::cell::Cell::new(0);
    let probe = consult::probe_with(
        client.bus_mut(),
        Wake::Break,
        consult::Kind::Bitmaps,
        &mut |_, _| {},
        &|| {
            asked.set(asked.get() + 1);
            asked.get() > 3
        },
    )
    .expect("probe");
    assert_eq!(probe.end, consult::End::Stopped);
    assert_eq!(probe.last_cid(), Some(0x1100));
    assert_eq!(probe.entries.last().map(|e| e.request.clone()), Some(vec![0x82]));
    assert!(probe.to_text().contains("end: stopped from the program"));
}

#[test]
fn test_results_read_each_supported_tid_once() {
    let (mut client, _) =
        Client::connect(SimEcu::demo(), &ALL, Wake::Break, Timing::default()).expect("connect");
    let before = client.link_mut().received.len();
    let tests = client.test_results().expect("mode 06");
    let tids: Vec<u8> = tests.supported[&Some(0x10)].iter().copied().collect();
    assert_eq!(tids, vec![0x01, 0x02, 0x05, 0x06, 0x07, 0x09, 0x29, 0x2A]);
    assert_eq!(tests.results.len(), 8);
    let evap = tests.results.iter().find(|r| r.tid == 0x07).expect("TID 07");
    assert_eq!((evap.cid, evap.value, evap.limit), (0x03, 0x0104, 0x00C8));
    assert!(!evap.limit_is_min() && !evap.within(), "over a maximum");
    let cat = tests.results.iter().find(|r| r.tid == 0x02).expect("TID 02");
    assert!(cat.limit_is_min() && cat.within(), "above a minimum");
    let sent: Vec<Vec<u8>> = client.link_mut().received[before..].to_vec();
    assert_eq!(sent[..2], [vec![0x06, 0x00], vec![0x06, 0x20]], "bitmaps first");
    assert_eq!(sent.len(), 2 + 8, "then each test once");
}

#[test]
fn no_mode_06_is_no_results() {
    let (mut client, _) = Client::connect(
        SimEcu::new(SimConfig::fx35_2003()),
        &ALL,
        Wake::Break,
        Timing::default(),
    )
    .expect("connect");
    let tests = client.test_results().expect("mode 06");
    assert!(tests.supported.is_empty() && tests.results.is_empty());
}

#[test]
fn clearing_never_goes_through_the_generic_path() {
    let (mut client, _) =
        Client::connect(SimEcu::demo(), &ALL, Wake::Break, Timing::default()).expect("connect");
    let before = client.link_mut().received.len();
    assert!(client.send(obd::Request::ClearCodes).is_err());
    assert_eq!(client.link_mut().received.len(), before, "nothing went out");
}

#[test]
fn reconnect_refuses_an_ecu_with_other_pids() {
    // Same key bytes and address, but it lists other PIDs: not the ECU being recorded (K-13).
    let mut client = fx35();
    client.supported(0x01).expect("supported");
    kline::Link::sleep(client.link_mut(), Duration::from_secs(8));
    client.link_mut().cfg.supported.remove(&0x0C);
    assert!(client
        .reconnect(Protocol::Iso9141, Wake::Break, [0x08, 0x08], Some(0x10))
        .is_err());
}

#[test]
fn mode_06_bitmap_as_the_fx35_sends_it() {
    // 48 6B 10 46 00 FF FE F8 F8 F1 + checksum, 2026-12-04: a CID byte FF, then TIDs 01-07, 09-0D,
    // 11-15, 19-1C and "more after 20", as the manual lists them (EC-80).
    assert_eq!(obd::pids::answer_len(&[0x46, 0x00]), Some(7));
    let bits = &[0xFF, 0xFE, 0xF8, 0xF8, 0xF1][1..];
    let tids = obd::pids::supported_from_bitmap(0x00, bits);
    assert_eq!(
        tids,
        vec![
            1, 2, 3, 4, 5, 6, 7, 9, 0x0A, 0x0B, 0x0C, 0x0D, 0x11, 0x12, 0x13, 0x14, 0x15, 0x19, 0x1A, 0x1B,
            0x1C, 0x20
        ]
    );
}

#[test]
fn consult_live_reads_only_its_list() {
    let mut cfg = SimConfig::demo();
    cfg.consult.as_mut().expect("consult").cids.insert(0x1201);
    let (mut client, _) =
        Client::connect(SimEcu::new(cfg), &ALL, Wake::Break, Timing::default()).expect("connect");
    let before = client.link_mut().received.len();
    let live = consult::open_live(client.bus_mut(), Wake::Break, consult::ECM)
        .expect("open")
        .expect("session");
    assert_eq!(live.tester, 0xFC);
    for _ in 0..3 {
        match consult::read_live(client.bus_mut(), &live, 0x1201).expect("read") {
            consult::Reply::Positive(d) => assert_eq!(d.len(), 2),
            other => panic!("{other:?}"),
        }
    }
    assert!(
        consult::read_live(client.bus_mut(), &live, 0x12DF).is_err(),
        "restarts the ECU"
    );
    assert!(
        consult::read_live(client.bus_mut(), &live, 0x1300).is_err(),
        "not on the list"
    );
    consult::close_live(client.bus_mut(), &live, true);
    let sent = &client.link_mut().received[before..];
    assert!(sent.iter().all(|p| consult::is_allowed(p)));
    assert_eq!(sent.last().map(|p| p[..].to_vec()), Some(vec![0x82]));
}

#[test]
fn tcm_live_reads_only_the_tcm_list_from_fc() {
    let mut cfg = SimConfig::demo();
    let c = cfg.consult.as_mut().expect("consult");
    c.address = Some(consult::TCM);
    c.ecu_id = "CL101".into();
    let (mut client, _) =
        Client::connect(SimEcu::new(cfg), &ALL, Wake::Break, Timing::default()).expect("connect");
    let before = client.link_mut().received.len();
    let live = consult::open_live(client.bus_mut(), Wake::Break, consult::TCM)
        .expect("open")
        .expect("session");
    assert_eq!((live.ecu, live.tester), (consult::TCM, 0xFC));
    for _ in 0..3 {
        assert!(matches!(
            consult::read_live(client.bus_mut(), &live, 0x1101).expect("read"),
            consult::Reply::Positive(_)
        ));
    }
    for not_listed in [0x1120, 0x1140, 0x1401, 0x1502, 0x1312] {
        assert!(
            consult::read_live(client.bus_mut(), &live, not_listed).is_err(),
            "{not_listed:04X}"
        );
    }
    consult::close_live(client.bus_mut(), &live, true);
    let sent = &client.link_mut().received[before..];
    assert!(sent.iter().all(|p| consult::is_allowed_unit(p)), "{sent:02X?}");
    assert_eq!(sent.last().map(|p| p[..].to_vec()), Some(vec![0x82]));
}

#[test]
fn unit_live_refuses_another_id() {
    let mut cfg = SimConfig::demo();
    let c = cfg.consult.as_mut().expect("consult");
    c.address = Some(consult::AWD);
    c.ecu_id = "CL101".into(); // the TCM's ID at the AWD address
    let (mut client, _) =
        Client::connect(SimEcu::new(cfg), &ALL, Wake::Break, Timing::default()).expect("connect");
    let before = client.link_mut().received.len();
    assert!(consult::open_live(client.bus_mut(), Wake::Break, consult::AWD).is_err());
    // C-18: the ABS has a live list now; nobody answers at its address here.
    assert!(consult::open_live(client.bus_mut(), Wake::Break, consult::ABS)
        .expect("open")
        .is_none());
    let sent = &client.link_mut().received[before..];
    assert!(!sent.iter().any(|p| p[0] == 0x22), "no data request: {sent:02X?}");
}

#[test]
fn abs_live_reads_only_its_own_list() {
    let mut cfg = SimConfig::demo();
    let c = cfg.consult.as_mut().expect("consult");
    c.address = Some(consult::ABS);
    c.ecu_id = "CG100".into();
    c.cids = [0x1102, 0x1208].into_iter().collect();
    let (mut client, _) =
        Client::connect(SimEcu::new(cfg), &ALL, Wake::Break, Timing::default()).expect("connect");
    let live = consult::open_live(client.bus_mut(), Wake::Break, consult::ABS)
        .expect("open")
        .expect("answered");
    assert!(matches!(
        consult::read_live(client.bus_mut(), &live, 0x1102).expect("read"),
        consult::Reply::Positive(_)
    ));
    // 1110 is on the AWD list, not on the ABS one: refused before sending.
    let before = client.link_mut().received.len();
    assert!(consult::read_live(client.bus_mut(), &live, 0x1110).is_err());
    assert_eq!(client.link_mut().received.len(), before);
    assert!(consult::ABS_WHEEL_CIDS
        .iter()
        .all(|c| consult::ABS_LIVE_CIDS.contains(c)));
}

#[test]
fn clear_sends_a3_14_a3_and_nothing_else() {
    let mut cfg = SimConfig::demo();
    let c = cfg.consult.as_mut().expect("consult");
    c.address = Some(consult::TCM);
    c.ecu_id = "CL101".into();
    let (mut client, _) =
        Client::connect(SimEcu::new(cfg), &ALL, Wake::Break, Timing::default()).expect("connect");
    let before = client.link_mut().received.len();
    let r = consult::clear_codes(client.bus_mut(), Wake::Break, consult::TCM).expect("clear");
    assert_eq!(r.end, consult::End::Complete);
    assert_eq!(r.before_list, Some((1, vec![vec![0x03, 0x27, 0x00]])));
    assert_eq!(r.clear, Some(consult::Reply::Positive(vec![0x54])));
    assert_eq!(r.after_list, Some((0, vec![])));
    let sent: Vec<Vec<u8>> = client.link_mut().received[before..]
        .iter()
        .map(|p| p.to_vec())
        .collect();
    let app: Vec<&[u8]> = sent
        .iter()
        .map(Vec::as_slice)
        .filter(|p| !matches!(p, [0x81]))
        .collect();
    assert_eq!(app, vec![&[0x1A, 0x81][..], &[0xA3], &[0x14], &[0xA3], &[0x82]]);
}

#[test]
fn clear_refuses_the_ecm_and_stops_on_silence() {
    let mut client = fx35();
    let before = client.link_mut().received.len();
    assert!(consult::clear_codes(client.bus_mut(), Wake::Break, consult::ECM).is_err());
    assert_eq!(
        client.link_mut().received.len(),
        before,
        "nothing sent for the ECM"
    );

    // No answer to the first A3: 14 is never sent.
    let mut cfg = SimConfig::demo();
    let c = cfg.consult.as_mut().expect("consult");
    c.address = Some(consult::ABS);
    c.ecu_id = "CG100".into();
    c.codes = None;
    let (mut client, _) =
        Client::connect(SimEcu::new(cfg), &ALL, Wake::Break, Timing::default()).expect("connect");
    let before = client.link_mut().received.len();
    let r = consult::clear_codes(client.bus_mut(), Wake::Break, consult::ABS).expect("clear");
    assert!(matches!(r.end, consult::End::EcuSilent(_)), "{:?}", r.end);
    assert_eq!(r.clear, None);
    assert!(!client.link_mut().received[before..].iter().any(|p| p[0] == 0x14));
}

#[test]
fn a_silent_unit_gets_two_wake_ups_from_fc_and_nothing_else() {
    let mut client = fx35();
    client.supported(0x01).expect("supported");
    let before = client.link_mut().received.len();
    let probe = consult::probe_kind(
        client.bus_mut(),
        Wake::Break,
        consult::Kind::Unit(consult::TCM, true),
        &mut |_, _| {},
    )
    .expect("probe");
    assert_eq!(probe.tester, None);
    assert_eq!(probe.no_answer.len(), 2, "{:?}", probe.no_answer);
    let sent = &client.link_mut().received[before..];
    assert!(sent.iter().all(|p| p[..] == [0x81]), "only wake-ups: {sent:02X?}");
    assert!(consult::open_live(client.bus_mut(), Wake::Break, consult::AWD)
        .expect("open")
        .is_none());
}

#[test]
fn a3_reads_codes_and_sends_nothing_else() {
    let (mut client, _) = Client::connect(
        SimEcu::new(SimConfig::demo()),
        &ALL,
        Wake::Break,
        Timing::default(),
    )
    .expect("connect");
    let before = client.link_mut().received.len();
    let c = consult::read_codes(client.bus_mut(), Wake::Break, consult::ECM).expect("codes");
    assert_eq!(c.end, consult::End::Complete);
    assert_eq!(c.list, Some((1, vec![vec![0x03, 0x27, 0x00]])));
    assert_eq!(consult::dtc_text(0x03, 0x27), "P0327");
    let sent: Vec<Vec<u8>> = client.link_mut().received[before..]
        .iter()
        .map(|p| p.to_vec())
        .collect();
    for p in &sent {
        assert!(
            matches!(p.as_slice(), [0x81] | [0x1A, 0x81] | [0xA3] | [0x82]),
            "unexpected request {p:02X?}"
        );
    }
    assert_eq!(sent.iter().filter(|p| p.as_slice() == [0xA3]).count(), 1);
    assert_eq!(sent.last().map(Vec::as_slice), Some(&[0x82][..]));
}

#[test]
fn a3_needs_the_known_id_and_stops_on_silence() {
    // The TCM's ID at the AWD address: refused before A3.
    let mut cfg = SimConfig::demo();
    let c = cfg.consult.as_mut().expect("consult");
    c.address = Some(consult::AWD);
    c.ecu_id = "CL101".into();
    let (mut client, _) =
        Client::connect(SimEcu::new(cfg), &ALL, Wake::Break, Timing::default()).expect("connect");
    let before = client.link_mut().received.len();
    assert!(consult::read_codes(client.bus_mut(), Wake::Break, consult::AWD).is_err());
    assert!(!client.link_mut().received[before..].iter().any(|p| p[0] == 0xA3));

    // A unit that does not answer A3: nothing after it, not even 82.
    let mut cfg = SimConfig::demo();
    let c = cfg.consult.as_mut().expect("consult");
    c.address = Some(consult::TCM);
    c.ecu_id = "CL101".into();
    c.codes = None;
    let (mut client, _) =
        Client::connect(SimEcu::new(cfg), &ALL, Wake::Break, Timing::default()).expect("connect");
    let before = client.link_mut().received.len();
    let r = consult::read_codes(client.bus_mut(), Wake::Break, consult::TCM).expect("codes");
    assert!(matches!(r.end, consult::End::EcuSilent(_)), "{:?}", r.end);
    let sent = &client.link_mut().received[before..];
    assert_eq!(sent.last().map(|p| p.to_vec()), Some(vec![0xA3]), "{sent:02X?}");
}
