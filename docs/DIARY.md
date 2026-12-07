# Development diary

Sessions on real cars: conditions, what the car answered, what changed because of it. The rules
that came out of them are in `docs/protocol.md`, where they cite this file as [FX35]. Raw logs and
recordings stay with the car's owner; one short recording is in `fixtures/` for the tests.

Car: Infiniti FX35 S50 2003, VQ35DE, engine ECU. Cable: K-K-L "VAG COM KKL 409.1" (FTDI), Windows 11.

## 2026-12-02, morning — first connection (0.1.0 pre-release)

Engine at idle, warming up (coolant 66–67 °C); USB latency timer at the default 16 ms.

| Item | What the car showed |
|---|---|
| Protocol | ISO 9141-2, 5-baud init, key bytes `08 08`. The ISO 14230 fast init gets only the cable's echo back, with the break wake-up and with the "byte 00 at 360 baud" one |
| ECUs answering | `10` only |
| 5-baud timing | sync `55` about 220 ms after the address |
| Answer timing | first byte about 30 ms after the request; bytes 16 ms apart, one or two at a time (the USB latency timer) |
| Supported PIDs | `01 03 04 05 06 07 08 09 0C 0D 0E 0F 10 11 13 14 15 18 19 1C 21` |
| O2 sensors | PIDs 14, 15, 18, 19: banks 1 and 2, sensors 1 and 2; sensor 2 not used for trim (B = `FF`) |
| Mode 09 | items 03–06 (no VIN); calibration IDs `1CG071` and `RX1001`; CVN not received |
| Modes 03 / 07 | no codes |
| Freeze frame | none (PID 02 = `00 00`) |
| PID 01 | `02 06 64 20` — open question, `docs/protocol.md` §9 |
| Speed | about 3 requests per second |

Bugs found and fixed:

- An ISO 9141-2 answer ended too early when its first bytes added up to the next byte: always for
  PID 04 ("bad message: 2 bytes"). Fix: the length comes from SAE J1979 (K-7).
- A repeated request could start while the ECU was still sending a long answer ("cable echo"
  errors). Fix: wait for a quiet line before each request, and longer after an error (K-5, K-11).
- Two calibration IDs were shown run together. Fix: 16 bytes each (O-5).

## 2026-12-02, mid-morning — after the fixes

Latency timer set to 1 ms. 18 PIDs of live data, no errors, about 300 ms per request — 100 ms of
it the wait for a second ECU that never answers. Fix: stop waiting once every ECU that answered
`01 00` has answered (K-12).

Open: "connection lost: no answer to keep-alive" 17 s after live data stopped; not known whether
the ignition had been switched off. Since 0.2.0 the app restores the link by itself (K-13).

## 2026-12-02, afternoon — clearing codes and the Consult II probe (0.3.0)

- Live data: one request every 195 ms (median), with K-12 and the 1 ms latency timer.
- Mode 04 (clear codes), ignition on, engine stopped: the ECU answered `44`; the codes read right
  after were empty.
- Consult II probe, three runs (idle cold, idle warm, rolling at 6 km/h), identical answers. After
  each run the OBD session came back by itself.

| Request | Answer |
|---|---|
| fast init to `10` from `FC` | `C1 5D 8F`: the ECM speaks KWP2000 by its own address, key bytes `5D 8F` |
| `1A 81` | `5A` + "1CG071" — the same text as the OBD calibration ID; no echo of `81` |
| `1A 80` | `5A 00 00` |
| `1A 82` | `5A` + "1CG07110" + `FF` ×6 + `00 00` |
| `1A 83` | `7F 1A 94` (a code outside ISO 14230-3) |
| `1A 84`…`1A 9F` | `7F 1A 10` (general reject) |
| `21 00`…`21 FF` | `7F 21 12`, every one (sub-function not supported / invalid format) |
| `82` | `C2` |

Consult II is there, but `21 xx` alone reads nothing. Code `12` is about the request's format,
not an unknown service (that would be `11`). Next: C-6, the four-byte form `21 xx 04 01`
(`docs/protocol.md` §11, added in 0.5.0). The ECU ID was cut to "CG071" in 0.3.0 (it has no echo of
`81`); fixed in 0.4.0.

## 2026-12-02, evening — C-6 (0.5.0)

Three probes: warming up (860 rpm, coolant 59 °C), idle (710 rpm, 67 °C), held at about 1840 rpm
in P (68 °C).

- First probe of the day: every short `21 xx` refused with `7F 21 12` as before; the four-byte
  `21 00 04 01`…`21 05 04 01` answered, everything above refused.
- Second and third probes, new sessions: now the short `21 00`…`21 05` answered as well, with the
  same data. The first `21 xx 04 01` seems to have changed something in the ECU that outlived the
  session (unconfirmed; the next ignition cycle will tell).
- The answers did not change with engine speed or temperature:

| Identifier | Data (4 bytes) |
|---|---|
| `00` | `80 00 00 00` |
| `01` | `01 1B 00 00` |
| `02`…`05` | `00 00 00 00` |

So these six are not live values. Live values on Nissan ECMs of these years are reached by a
two-byte common identifier (CID): either read directly with `22 hh ll`, or put into identifier `81`
with the Nissan service `AC 81 02 hh ll` and read with `21 81 04 01` (logs from other people,
`docs/protocol.md` §11.4). Next: a CID probe, after its own specification and approval.

The session ended with "port error: access denied" while idle: Windows lost the COM port (cable
pulled out or USB reset). The app gave up at once, as designed for a missing port; it also wrote a
misleading "live data stopped" line, fixed in the next version.

## 2026-12-02, evening — C-7 (0.6.0)

Two CID probes, idle (710 rpm, coolant 67 °C) and about 1600 rpm (70 °C). Both identical: every
`22 1000`…`22 15FF` refused with `7F 22 12` (invalid format), `1A 81` and `82` as before. The ECM
does not read CIDs directly with service `22`. Next: the `AC` route (C-8), after its own
specification and approval.

## 2026-12-02, late evening — C-8 (0.7.0)

First `AC` probe, idle, coolant 75 °C. A minute before, over OBD, everything looked normal: about
650 rpm, closed loop, short trims near zero, long trims −5…−8 % on both banks, front O2 sensors
switching.

About halfway (730 of 1536, so near CID `12D0`…`12E0`) the engine stalled. The probe broke off with
an error that was not logged, and no report was written; the owner does not remember how it was
interrupted.

Whether the probe caused it is not known. By design `AC` and `21` only read; the one way they could
stall an engine is an ECU firmware fault on some unknown CID that makes it restart. A coincidence is
just as possible. 0.7.1 runs C-8 only with the engine off, stops by itself if the ECU goes quiet,
and keeps the report whatever happens (`docs/protocol.md` §11.5). Next: the same probe, engine off.

## 2026-12-04 — C-9 answers; the cause of the stall (0.12.0)

Ignition on, engine off, coolant 77–79 °C.

**`22 hh ll 04 01` works.** `1000`…`10FF` are all refused with `7F 22 10`; from `1100` on, most
CIDs answer `62 hh ll` + 1 byte (`11xx`) or 2 bytes (`12xx`), some `7F 22 12`. 332 CIDs answered
between `1100` and `12AE` alone. `AC 81 02 hh ll` + `21 81 04 01` works too and gives the same
values (`12C4` → `4F 26`, `12D1` → `2C 92` both ways).

**Some CIDs restart the ECM.** After `12AE` answered, `12AF` and `12B0` got no answer, and the fuel
pump primed — as it does when the ignition is switched on: the ECM had restarted. Started again
from `12B1`: the same at `12BF`; from `12C1`: the same at `12DF`. The `AC` probe from `12C1`
defined `12DF` (`EC 81`), and reading it (`21 81 04 01`) restarted the ECM. So it is reading the
value of `12AF`, `12BF`, `12DF` that restarts it.

This explains 2026-12-02: the `AC` probe with the engine idling reached the `12D0`…`12E0` area
and the engine stalled. The ECM restarted on `12DF`; at idle that stops the engine. Since 0.13.0
these three CIDs are never sent, and a probe that hears the ECM restart skips the CID, wakes it
again and goes on.

Values against OBD at the same moment (engine off): `1101` = `81` → −50 = 79 °C, OBD coolant 79 °C;
`1106` = `53` → −50 = 33 °C, OBD intake air 32 °C; `1209` = `00 5B`, OBD MAF `00 5B` (0.91 g/s);
`1102` = 0 and `1201` = `00 00` with the car standing, engine off; `1103` = `93` → ×0.08 = 11.8 V
(engine off); `1123`/`1124` = `64` (100: no correction); `1111` = `28` → −50 = −10 °C (fuel tank;
it was cold outside).

**OBD the same day.** CVN came at connection: `032FEBA3 0000933E`. PID 01 reported 1 confirmed
code while mode 03 answered with none. Mode 06: `06 00` → `48 6B 10 46 00 FF FE F8 F8 F1` + checksum
— a CID byte `FF` before the bitmap, which 0.12.0 did not expect (it cut the message one byte
short and saw a checksum error). The bitmap lists TIDs 01–07, 09–0D, 11–15, 19–1C and more after
20: exactly the manual's table (EC-80), catalyst tests (01–04) included — so the catalyst monitor
exists, and PID 01 saying "not supported" is how this ECM reports, not our decoding.

Later the same evening, reading the report again: `1100` → `E4 41 9B E1`, `1120` → `3C 2C 09 81`,
`1140` → `1F 01 00 C1`, `1160` → `20 00 00 00`, `1200` → `B7 AF 00 F1`, `1220` → `E0 60 00 00`.
Read as OBD-style bitmaps they list 54 CIDs, with the last bit chaining to the next bitmap exactly
where the next one exists (`1160` and `1220` end it). Taken as the ECM's own list of Data Monitor
CIDs; C-10 reads those (0.14.1).

## 2026-12-04, evening — CIDs past 12E0; Consult live data on a running engine (0.14.2)

**Number probe, engine off, `12E1`…`14FC`** (`22 hh ll 04 01`, started again by hand after each stop).
The ECM restarted 22 times: `12E8 12EC 12F4 12FC 1456 1466 1486 148F 1493 149B 14A3 14AB 14B3 14BB
14C3 14CB 14D3 14DB 14E3 14EB 14F3 14FB`. Past `1490` it is every eighth CID, in tables of 8-byte
records (`F4`, `04`, two equal bytes, `F4`, then the CID that restarts); `12E1`…`12FF` look like the
same records as 2-byte words. The probe was stopped there: the fuel pump primed every 8 CIDs. Since
0.14.3 all 22 are refused like `12AF`/`12BF`/`12DF`.

**Two more bitmaps.** `1300` → `7B FF 20 00` and `1400` → `FF F9 FF F8`, read the same way as
`1100`/`1200`: `1302`–`1305`, `1307`–`1310`, `1313` (15 CIDs, 2 bytes each, last bit 0: no `1320`);
`1401`–`140D`, `1410`–`141D` (27 CIDs, 1 byte each, all `00` with the engine off). Every listed CID
answered and none restarted the ECM. Unlisted ones either answer zeros (`1301`, `1306`, `1311`,
`140E`, `140F`) or are refused (`1312`, `1314`…`13FF`, `141E`, `141F`). `1420` answers `00 00 00 00`.
`1421`…`1455` answer though unlisted (constant bytes, look like tables). On other Nissans `13xx`
holds switches; `1303` `F0 F0`, `1304` `90 90`, `1309` `10 02`, `130F` `DF FF` look like bit fields.
`15xx` not probed.

**Consult live data, engine started cold** (coolant 38 °C, ~4 min idle, then a short rise to
2500 rpm and a few pedal presses), 17 CIDs, ~7 values/s. OBD recorded a minute later, warm.

| CID | Formula | Cold idle → warm idle | Against |
|---|---|---|---|
| `1201` | ×12.5 rpm | 1275 → 690–750; 2500 at the top | OBD 650–700 a minute later; EC-98 650 ± 50 |
| `1101` | −50 °C | 38 → 69 | OBD 71 a minute later |
| `1209` | ×0.01 g/s | 9.9 → 4.0–4.3 | OBD 3.7–4.2; EC-139 2–6 |
| `1204` | /200 V | 1.70 → 1.23 | EC-138 1.1–1.5 at idle |
| `1206`/`1207` | ×0.01 ms | 3.1 → 2.3–2.4 | EC-139 2.0–3.0 |
| `1208` | /2048 ms | 4.6 → 3.4 | EC-138 2.5–3.5 |
| `1123`/`1124` | A % | 92–108 around 100 | OBD STFT ±5 % |
| `110A` | 110 − A ° | 13–16 at idle; ~41 at 1600–2200 off load | OBD 14–16 at idle, 39–42 at 2000 |
| `1117` | A×100/255 % | 29 → 23 | EC-139 5–35 |
| `120F` | /200 V | 0.70 → 0.56; rises with the pedal | EC-138 over 0.36 V |
| `120D` | /200 V | 0.64; 0.88 pressed a little | EC-138 0.5–1.0 released |
| `1135` | A/2 − 64 ° | 0 → 1–1.5 | EC-139 −5…5 |
| `1118` | A/100 V | switches 0.05–0.92 | OBD `14` switches 0.03–0.9 |
| `111A` | A/100 V | 0.28 all along | OBD `15` 0.28 with the engine off |
| `1138` | A×25/64 % | 0 all along | not enough: only zeros |

All but `1138` taken as checked (0.14.3). OBD and Consult were not read at the same time; the
OBD recording a minute later confirms ranges, not single samples.

**After Consult.** The OBD session woken right after the Consult live data gave no CVN in 26 tries
and dropped once at the start of live data; woken again a minute later, everything (CVN included)
answered. Two Consult live runs stopped before the first value left empty CSV files; 0.14.3
deletes such files.

## 2026-12-05, morning — `1500`, the other three units, 13xx bits (0.20.0)

Ignition on, engine off (coolant 70–74 °C, it had run before), car in P, parking brake on, then
the engine started. Nothing restarted, no probe stopped on silence; the fuel pump did not prime
during the probes.

**ECM bitmap probe.** `1500` → `7F C0 00 00`: `1502`–`150A`, nine 2-byte CIDs, the same three times
(`docs/protocol.md` §11.9). With them the ECM lists 105 CIDs. The rest answered as on 2026-12-04.

**TCM `18`, ABS/VDC `28`, AWD `22`.** All three answer from `FC` (§11.13): IDs `CL101`, `CG100`,
`CG100`; ABS key bytes `6D 8F`, the others `5D 8F`. Bitmaps list 83, 33 and 24 CIDs; in research
mode each list was read three times without a restart. The first AWD wake-up got only the cable's
echo; the next one answered. No warning lamps were reported.

**13xx live, 90 s, engine off**, the actions done in order, then (not in the plan) brake held while
going through every selector position. Transitions:

| t, s | CID | Bits | Action |
|---|---|---|---|
| 14.9 | `1304` | b4 0 → 1, stays | heater fan on |
| 53.9 / 57.6 | `1305` | b2 1, then 0 | brake pressed and released |
| 54.8 / 56.6 | `130D` | b4 1 → 0 and b5 0 → 1, back | same press |
| 63.2–76.2 | `1305` b2, `130D` b4/b5 | pressed all along | brake held |
| 64.6 / 68.4 / 70.3 / 75.9 | `1302` | b2 0, 1, 0, 1 | P → R, N, D (and lower), back to P |

So 1 = on, and `1302` b2 is 1 in P and N. `1303` b6/b7 flicker the whole time (front O2 rich/lean
bits with the engine off). Headlights, rear defogger and the cruise buttons changed nothing:
`1302` b5 LOAD SIGNAL and `130D` b0–b3 stayed 0 with the engine off. `130B` b2/b3 and `1307` b1 were
0 in the probe at 09:05 and 1 at 09:11.

**Consult idle, 36 s, warm-ish (coolant 75 °C)**, against the manual:

| CID | Value | Manual |
|---|---|---|
| `1201` | 625–663 rpm | EC-98 650 ± 50 |
| `1209` | 3.6–4.0 g/s | EC-139 2.0–6.0 |
| `1204` | 1.19–1.21 V | EC-138 1.1–1.5 |
| `1206`/`1207` | 2.40–2.55 ms | EC-139 2.0–3.0 |
| `1208` | 3.33–3.43 ms | EC-138 2.5–3.5 |
| `1123`/`1124` | 100–103 % | about 100 |
| `110A` | 15–17° | EC-139 13–18 |
| `1117` | 23–24 % | EC-139 5–35 |

All in range; `1208` near the top, coolant not yet at full temperature. No idle learning needed.

**OBD, 59 s**: idle 650 rpm, then 28 s between 1400 and 2600 rpm (steady 2600 only for the last
7 s), then idle. Trims STFT −12…+8 %, LTFT −5…+5 %; both front O2 sensors switch 0.04–0.8/0.9 V; MAF
3.7–3.9 g/s at idle, about 14 g/s at 2600; timing 15–16° at idle, about 43° at 2600 off load. No
stored or pending codes before and after. Fuel at idle by the estimate: about 1.25 L/h.

Not done this time: 13xx with the engine running (A/C, steering, cooling fan) and the stall watch.

## 2026-12-05, afternoon — TCM and AWD live data (0.23.0)

Engine running, warm, car standing in P with the parking brake on. No reading stopped on silence.
Twice the first wake-up of the TCM got no answer right after an OBD session; pressing Start again
worked (since 0.24.0 the program wakes another unit a second time by itself, 2 s later). No
voltmeter reading this time.

**ATF set, 26 s.** `110B`/`110C` 71/72 °C (A − 40), sensor voltages `110D`/`110E` 1.02/0.82 V
(at 25/28 °C in the morning: 2.46/2.14 V, so a falling NTC curve, as it should be). `110F` 13.6 V
with the engine running (11.6 V in the morning, engine off). `112B`–`112E` again equal `110B`–`110E`.

**Speeds, 41 s, two revs to about 2000.** `1107` ENGINE SPEED (A × 32) 640 rpm at idle, the ECM's
`1201` read 625–663 this morning; 2000–2300 at the revs. `1104` TURBINE REV just below it
(608 at idle) and `1106` F CARR GR REV at a fixed 0.68 of the turbine in P: both behave as named.
`1101`–`1103`, `113C`, `1105`, `111C` 0, standing in P. `1108` TC SLIP 2–28 (× 2), noisy, not the
engine–turbine difference: scale or sign unknown. `1124` (published as TRGT GR RATIO) follows
engine speed, slightly ahead of it: not a ratio on this TCM. `130B` 0 (GEAR 1).

**Selector, 31 s** (brake, P → R → N → D, manual mode with + and −, D, P):

| t, s | Change | Meaning |
|---|---|---|
| 5.4 / 26.9 | `1304` b3 1 / 0 | BRAKE SW |
| 7.7 / 11.0 / 14.2 | `1307` b0 → b1 → b2 → b3 | P, R, N, D indicators |
| 7.7 | `1309` b1 0, b2 1; back at N | STARTER RELAY in P/N, BACK-UP LAMP in R |
| 16.3–22.7 | `1307` 0, `1303` b0 1 b1 0, `130F` 4 | manual mode; SHIFT MODE 0 auto, 4 manual |
| 22.7 / 24.8 | `1307` b3, then b0 | D, P |

The + and − taps (`1303` b2/b3) were not caught: each bit is read about once a second. `1309` b6
(unnamed) follows P/N like b1. `130A` low bits: P `04`, R `0C`, N `04`, D `00`, manual `03` (b7
always 1); not the one-hot of the source.

**Solenoids, 50 s, P then D on the brake.** Commanded and measured equal within a count throughout:
line pressure 0.58–0.59 A, I/C 0.72–0.73, FR/B 0.68–0.70, D/C 0.73–0.74, TCC and HLR/C 0.01 A.
At the shift to D, line pressure and I/C dipped to 0.55 and 0.59–0.63 A for about 2 s.

**AWD, 52 s** (P, D on the brake, steering left then right). `1110` ETS SOLENOID 0 A all along.
`1302` `08 0C` with the engine running, `04 0C` with it stopped this morning: b3/b2 look like
ENG SPEED SIG RUN/STOP. `1106` 107–112 running, 95 engine off: tracks the supply (about A / 8 V,
not confirmed). `110B`/`110C` D4/D5 running, F8 off. `1206` and `1208` 30 running, 0 off. `1301`
b4 cleared for about 5 s once. Steering changed nothing, as expected standing.

After the last run the OBD link did not come back (keep-alive unanswered, then the port closed).

## 2026-12-06 — TCM and AWD while driving (0.26.0)

About 15 minutes of town driving up to 83 km/h, a passenger at the laptop, then standing tests.

**One stop.** At 112 s into the first TCM run (accelerating in 2nd, 37 km/h) the TCM gave no valid
answer to `1102`. The program stopped as designed (no more bytes, connection closed); reconnecting
worked and the next runs (4 min and 3.5 min) had no error. Nothing happened to the car.

**Gears.** With the speed set (`1101`–`1108`, `111C`, `1124`, `113C`, `130B`):

| Gear (`130B` + 1) | `1104` / `1103` | `111C` | `111C` / 64 | km/h seen |
|---|---|---|---|---|
| 1 | 3.68 | 199–226 | 3.1–3.5 | 12–51 |
| 2 | 2.24 | 144 | 2.25 | 13–83 |
| 3 | 1.48 | 94 | 1.47 | 26–49 |
| 4 | 1.00 | 63 | 0.98 | 36–71 |
| 5 | 0.83 | 53 | 0.83 | 49–67 |

In 4th `1103`, `1104`, `1105`, `1106` read the same byte: direct drive, so output and turbine speed
share the A × 32 scale and `130B` counts gears from 0. `111C` is the ratio × 64 (the published
× 0.125 is wrong here); the speed resolution (32 rpm) makes 1st coarse. `113C`, published as
VEHICLE SPEED, follows `111C`. `1101`/`1102` (km/h) stay proportional to `1103` (about 26 rpm per
km/h in 4th and 5th); not yet compared with the speedometer. `1108` is signed: up to `7F` under
load, `AF`–`FB` when coasting (turbine faster than engine). No lock-up seen in this driving.

**Manual mode** (standing): `1303` b2 UP SW LEVER and b3 DOWN SW LEVER, each held about 2 s, came
through; `130F` 4. `1307` b4–b7 never set: in manual mode all position indicators are 0.

**Selector, standing, full list.** `1301` b0–b3: P `00`, R `09`, N `03`, D `0F`: range switch
contacts, names unknown. `1121`–`112E` carry the bytes of `1101`–`110E` (`1124` = `1104`, `1127` ≈
`1107`, `1128` ≈ `1108`, `112B`–`112E` = `110B`–`110E`); the published names for `1121`–`1124` do
not apply. ATF 53/58 °C, `110F` 13.9 V.

**AWD.** `1202`–`1205` 0 standing, rising together with speed to `5680` (86 at U16/256), parting by
a few percent in turns: four wheel speeds by TF-45, scale not checked. `1110` ETS SOLENOID jumps to
0.3–2.2 A on hard starts and is 0 otherwise; `1109` rises with the throttle (0–C8). `1301` b4 goes
to 0 while braking. `1209` `3C00` above town speed, `1E00`/`0A00` near a stop.

**Engine, after the drive.** Consult idle: 662 rpm, coolant 83 °C. OBD: no stored code, **P0327
pending** (knock sensor 1 circuit low, bank 1); mode 06 TID `30` CID `8B` 0 against a minimum of 6,
the only result outside its limit. No codes on 2026-12-05.

**Added after talking it over.** The speed shown by `1101` matched GPS during the drive. The owner
turned right first and left later: after correcting each wheel value for the acceleration within its
read cycle (the four are read one after another), the low-speed turns put `1203`/`1205` outside in
the first turn and `1202`/`1204` outside in the later one, and the front value above the rear on each
side in most turns: `1202` front right, `1203` front left, `1204` rear right, `1205` rear left (the
order the ABS sources give for its wheel rpm, FR, FL, RR, RL). The TCM position indicators 4/3/2/1
stayed 0 because the gears did not change in manual mode at low speed; they stay unchecked.


## 2026-12-07 — manual mode while driving, TCM in town (0.31.1)

Winter town driving, up to about 65 km/h. OBD came up on ISO 9141 this time (key bytes `08 08`).
Three Consult runs: AWD with the AWD tab's 8 CIDs (83 s), then the TCM full list twice (2 and 11
min, 47 CIDs, a full cycle every 5.7 s).

**Start.** Both TCM starts that followed another Consult run got no answer to either wake-up; the
next press, 10–16 s later, connected. **Reconnect.** In the 11-minute run the TCM gave no valid
answer 7 times (`130B`, `1102`, `112E`, `110E` twice, `1111`, `111B`); each time the program
reopened the session in 6–14 s and went on. No lamps, no codes noticed.

**Manual mode.** The owner switched manual mode on and off with the brake pressed, then drove off
in manual and went up through the gears. `130F` 4 in manual mode, 0 in D (seen on every switch).
`1303` b0/b1 and `1307` b3 (D) follow it; `1307` b4–b7 stayed 0 in manual 1st–4th as well, so the
4/3/2/1 indicators are not used by this lever. `1310` is the gear chosen in manual mode, A + 1: 2nd
with the ratio at 2.29 (`130B` 01), 1st after a downshift (ratio 3.64, `130B` 00), and 4th while
`130B` still read 3rd and the ratio was 1.30 between them, so it leads the actual gear during a
shift; it is 0 outside manual mode. `130D` NEXT GR POSI: equal to `130B` in 84 of 103 readings, one
gear ahead or behind only while shifting (e.g. 3rd while `130B` was 2nd and the ratio already
1.45): the target gear, A + 1. `1309` b0 and b7 (ON/OFF solenoid and its monitor) were set only in
manual 1st and 2nd, presumably for engine braking; in R `1309` b2 (back-up lamp), in P b1 and once
b6 (unnamed). The UP/DOWN bits were not caught: short presses fall between two reads of `1303`.

**Lock-up.** `1110`/`1116` TCC 0.27–0.33 A, commanded and measured equal, in 4th and 5th at
44–63 km/h; at other times 0.01 A. With 5.7 s per cycle `1104`, `1107` and `1108` are read about a
second apart, so whether the converter was locked cannot be told. Needs a short list and a steady
70–90 km/h.

**AWD.** Wheels up to about 60 km/h (U16/256), together within a few percent; `1110` 0.9 and 1.2 A
on two hard starts, 0 otherwise; `1301` b4 drops when braking. Afterwards the owner compared
the AWD tab with GPS while driving: the wheel speeds match, so the U16 / 256 km/h scale is checked.

**Changed (0.32.0, 0.32.1).** Wheel speeds `1202`–`1205` checked; `130D`, `130F`, `1310` checked; `1309` b0/b7 seen; new TCM set
"lock-up" (7 values, about one cycle a second).
