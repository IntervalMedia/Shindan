# K-line and OBD-II — protocol notes

This is the working specification for Shindan. Every fact has a source; anything not confirmed on
a car is marked **unconfirmed** together with the way to check it.

Sources:

- **[14230-2]** ISO 14230-2, Keyword Protocol 2000, data link layer: header formats, checksum,
  fast init and 5-baud init, timing parameters P1–P4, W1–W5.
- **[14230-4]** ISO 14230-4, requirements for emission-related systems (OBD on KWP2000):
  addresses `33`/`F1`, timing limits for OBD.
- **[9141-2]** ISO 9141-2, CARB requirements for interchange of digital information: 5-baud init,
  key bytes, OBD headers.
- **[J1979]** SAE J1979, E/E diagnostic test modes: services 01–09, PID formulas, monitor status.
  The PID table is also public, e.g. the Wikipedia article "OBD-II PIDs".
- **[J2012]** SAE J2012, diagnostic trouble code definitions: code format and generic titles.
- **[NISSCAN]** NissScan forum, thread "03 Infiniti FX35" (2013): on the 2003 FX35 the engine and
  ABS ECUs use Consult II over the K-line, other ECUs probably Consult I over Rx/Tx.
- **[OBDTESTER]** obdtester.com, "Nissan DDL": Nissan DDL (Consult I) on a 16-pin connector uses
  pins 12 (TX), 13 (RX) and a clock on 9, 14 or 15.
- **[DAP4CS]** dap4cs.com, "KWP2000 one-byte header": Nissan ECUs answer KWP2000 messages without
  address bytes.
- **[14230-3]** ISO 14230-3, Keyword Protocol 2000, implementation: service identifiers
  (`1A` readECUIdentification, `21` readDataByLocalIdentifier, `82` stopCommunication, …) and their
  negative answer `7F sid code`.
- **[NISPROG]** nisprog (github.com/fenugrec/nisprog, GPL-3; read for facts, no code taken): Nissan
  ECUs of the 2000s are reached by ISO 14230 fast init with physical addressing, tester `FC`, ECU
  `10`, headers with addresses and a length byte (it assumes key bytes `8F EA`); `1A 81` returns the
  ECU ID in 5 bytes after the first two bytes of the answer `5A …`.
- **[SCANTECH]** scantech.proboards.com, "Nissan Consult II functions": Consult II is on the K-line
  (pin 7) and uses KWP2000; a 2001 Sentra ECM answers generic OBD-II by ISO 9141 and Consult II by
  KWP2000 — the same split our FX35 showed.
- **[NDS]** nisscan.com, "Which NDS software": Nissan 2002–2008 use Consult II (DDL2) over the K-line.
- **[EC]** Infiniti FX35/FX45 S50 2003 service manual, section EC (revision 2004 April), VQ35DE
  part. Cited by page: EC-80 (how to erase diagnostic information), EC-82 (what erasing clears),
  EC-123…EC-134 (CONSULT-II functions and data monitor), EC-125 (CONSULT-II converter), EC-135/136
  (generic scan tool: ISO 9141, modes), EC-138 (reference values), EC-144 (specification values).
  The manual's text is not copied into this repository.
- **[RRFORUM]** RomRaider forum, "Logger - Error When Attempting to Log TCM or ABS Module" (2022):
  logs of a Nissan K-line session — `81 10 FC 81` answered `C1 5D 8F`, then `1A 81`, `1A 80`,
  `22 11 00` (checking support of service `22`), `AC 81 02 13 0D` answered `EC 81`, then
  `21 81 04 01` answered `61 81` + data; an ABS unit refused CID `1500`.
- **[PCCAR]** pccar.ru forum, "Автомобильные протоколы и их получение", page 2: a Nissan session log —
  `81 10 FC 81` answered `C1 5D 8F` (the same key bytes as our FX35), `AC 81 02 11 01` answered
  `EC 81`, then `21 81 04 01` answered `61 81` + one byte, repeated. The same thread has a TECU III
  capture (Nissan Avenir W11, 2017) defining three CIDs in one message,
  `AC 81 02 11 01 02 11 03 02 12 01` → `EC 81`, then `21 81 04 01` → `61 81` + four bytes, and a
  Multitronics capture reading `22 11 01 04 01` → `62 11 01` + one byte.
- **[FX35]** Our own sessions on an Infiniti FX35 S50 2003, VQ35DE (engine ECU): `docs/DIARY.md`.

## 1. Physical link

| Item | Value | Source |
|---|---|---|
| Connector | OBD-II 16-pin; K-line on pin 7, ground 4/5, battery 16 | [14230-4], [9141-2] |
| Cable | K-K-L (USB serial chip + K-line transceiver); FTDI FT232R recommended | — |
| Serial | 10400 baud, 8 data bits, no parity, 1 stop bit | [14230-2], [9141-2] |
| Echo | one wire for both directions: the cable returns every byte we send | [14230-2] (single-wire bus) |
| Consult I | pins 12/13 (+ clock), not the K-line: a K-K-L cable cannot reach those ECUs | [OBDTESTER], [NISSCAN] — **unconfirmed** for the FX35 |

## 2. Protocols on pin 7

| Protocol | Wake-up | Key bytes | Framing |
|---|---|---|---|
| ISO 14230-4, fast init | 25 ms low, 25 ms high, then `C1 33 F1 81 66` (StartCommunication) | answer `83 F1 xx C1 kb1 kb2 cs` | ISO 14230-2 |
| ISO 14230-4, 5-baud init | address `33` at 5 baud | `55`, kb1, `8F` | ISO 14230-2 |
| ISO 9141-2 | address `33` at 5 baud | `55`, `08 08` or `94 94` | `68 6A F1` / `48 6B xx` |

Sources: [14230-2], [14230-4], [9141-2]. The 2003 FX35 engine ECU answers **ISO 9141-2** only,
key bytes `08 08`; the fast init gets only the cable's echo back [FX35]. "Automatic" still tries
the fast init first (it costs 0.4 s) because other Nissans of these years may use it.

## 3. Framing

**ISO 14230-2** ([14230-2]). Format byte: bits 7–6 address mode (`00` none, `10` physical, `11`
functional, `01` CARB), bits 5–0 data length (0: a separate length byte follows the addresses).
Then target, source (if addressed), length byte (if needed), data, checksum = sum of all bytes
modulo 256. Our requests: `C0|len 33 F1 data cs` ([14230-4]). Answers are accepted in every
header format, including Nissan's one-byte header without addresses ([DAP4CS]).

**ISO 9141-2** ([9141-2], [J1979]). Request `68 6A F1 data cs`, answer `48 6B ecu data cs`, at most
7 data bytes, same checksum. There is no length byte (see K-7).

## 4. Our rules on top of the standards

| ID | Rule | Why |
|---|---|---|
| K-1 | Before any wake-up: line released, 300 ms quiet, input discarded. | W5 ≥ 300 ms [14230-2]; the cable may hold junk from earlier. |
| K-2 | "Automatic" tries fast init first, then one 5-baud init; its key bytes decide between ISO 14230 and ISO 9141-2. | Fast init takes 0.4 s, the 5-baud init 2.5 s. |
| K-3 | The fast-init low pulse is made with the serial break signal (default) or with one `00` byte at 360 baud (start bit + 8 zero bits = 25 ms). Sleeps for the wake-up spin for the last few ms. | Windows' sleep may overshoot by up to 15.6 ms; TiniL is 25 ± 1 ms. Which method works through a given cable is **unconfirmed** until tried on the car. |
| K-4 | Every byte we send is written alone with P4 = 5 ms after the previous one; then the echo is read and compared. After the fast init the echo is detected: if the bytes read back are not our message, they are the start of the answer and are kept. | P4 is 5–20 ms for OBD [14230-4]; the echo proves the cable and the line work. |
| K-5 | Wait for an answer up to 100 ms (P2) and for the rest of a message up to 80 ms between bytes. Before each request the line must have been quiet for 60 ms (P3): bytes still arriving are read and thrown away until it is. | The standard P2max is 50 ms and P1max 20 ms; the USB chip adds up to its latency timer (16 ms by default). An ECU may still be sending a long answer: talking over it garbles both ([FX35]: "cable echo" errors). |
| K-6 | 5-baud init: address `33`, sync `55` within 400 ms, key bytes, then after 30 ms (W4) the inverted key byte 2; the ECU must answer `CC` (inverted address). | [9141-2], [14230-2]. |
| K-7 | ISO 14230: a message ends when the length from its header is reached. ISO 9141-2: the length comes from the answer's first data bytes (SAE J1979: `41 pid` + the PID's size, `42 pid frame` + size, `43`/`47` + 6, `49 00/02/04/06 n` + 4, `7F sid code`). Only for anything else, the message ends after 20 ms of silence once its checksum matches, or after 80 ms regardless; more than 11 bytes is an error. | ISO 9141-2 has no length byte. Ending at "checksum matches" is not safe: `48 6B 10 41 04` adds up to its own last byte, so every PID 04 answer looked complete after five bytes whenever the USB delivered the rest 16 ms later ([FX35]). |
| K-8 | After a request, every answer arriving within P2 of the previous one is collected (several ECUs may answer one functional request). `7F sid 78` ("response pending") extends the wait to 5 s. | [14230-2]. |
| K-9 | No message closes the session: it ends by itself after 5 s without requests (P3max). While connected and idle, the app sends `01 00` every 2 s. | P3max = 5 s [14230-4]; StopCommunication is not needed and stays off the allow-list. |
| K-10 | When no wake-up works, the error lists what each attempt heard: nothing at all (cable or wiring), only the cable's echo (the ECU did not wake up), or which bytes came back (wrong protocol or timing). | Silence and a wrong answer need different fixes. |
| K-11 | After a failed exchange, wait for 300 ms of quiet line before the one repeat (O-2). | The ECU may have paused inside an answer and still be finishing it. |
| K-12 | Current data and freeze-frame requests take one message per ECU: once every ECU that answered `01 00` has answered, the exchange is complete and the 100 ms wait for more answers is skipped. Codes and vehicle information still wait. | On the FX35 that wait was 100 ms of the 300 ms per request [FX35]. A late answer from an unexpected ECU is harmless: K-5 throws it away before the next request. |
| K-13 | Three failed or unanswered requests in a row (live data), or two unanswered keep-alives, mean the link is lost. The app then wakes the ECU again with the protocol and wake-up that worked, every 0.5 s for up to 60 s, and accepts the link only if the key bytes are the same and the same ECU answers `01 00`. Live data and its recording carry on in the same file, with `link-lost` / `link-restored` events. If the serial port itself is gone, or 60 s pass, it gives up and the recording is closed. | A cable that slipped out, or the ignition switched off and on, makes the ECU close the session after P3max (K-9); it answers again only after a new wake-up. Another ECU on the line must not continue somebody else's recording. Since 0.12.0 the ECU must also list the same PIDs in `01 00` as at connection. |
| K-14 | A wake-up that got an answer but failed (unknown key bytes, a broken handshake) is followed by 5 s of quiet line before the next attempt. | The ECU may have opened a session; it ends after P3max (5 s). A silent attempt needs no such wait. |
| K-15 | An exchange counts as answered by an ECU only when that ECU sends a positive answer to this service or refuses this service (`7F sid code`). At most 10 "response pending" (`7F sid 78`) per request, and only for this service. | A stray or unrelated message must not end the wait for the real answer, and an ECU that keeps saying "pending" must not hold the program forever. |

## 5. What may be sent (allow-list)

Only these requests exist in the program (`crates/obd/src/request.rs`). They are values of a type,
not bytes: the code has no way to send anything else. The test
`only_allowed_requests_reach_the_wire` runs every request the program can make against the
simulator in all three protocols and checks every byte that reached the line.

| Bytes | Meaning | Source |
|---|---|---|
| `81` | StartCommunication (fast init) | [14230-2] |
| `01 pid` | Current data (`00`, `20`, … list supported PIDs) | [J1979] |
| `02 pid 00` | Freeze frame 0 | [J1979] |
| `03` | Confirmed fault codes | [J1979] |
| `06 tid` | On-board test results (`00`, `20`, … list the supported test IDs) — O-7, O-8 | [J1979][EC p. EC-80] |
| `07` | Pending fault codes | [J1979] |
| `09 00`–`09 06` | Vehicle information (VIN, calibration ID) | [J1979] |
| `04` | **Clear** diagnostic information — only as in O-6 | [J1979][EC p. EC-136] |

Not sent, on purpose: `08` (on-board test control, e.g. the EVAP leak test: it makes the ECU act),
`05` (the FX35 manual lists its oxygen sensor tests under mode 06, EC-80), and every KWP2000 or Nissan service outside §11 (`10`, `14`, `27`, `2C`–`3D`, …). Consult II
has its own list in §11; those requests go only to the engine ECU by its own address.

| ID | Rule |
|---|---|
| O-1 | `Client::send` takes a `Request`; before sending it checks the bytes against the allow-list again. |
| O-2 | A garbled exchange (checksum, framing, timeout, echo) is repeated once; every request it applies to only reads, so a repeat is always safe. Clearing codes is never repeated (O-6). |
| O-3 | Supported PIDs: `01 00`, then `01 20`, `01 40`… while the last bit of the previous bitmap is set. |
| O-4 | O2 sensor names follow PID 13 (2 banks × 4 sensors) or PID 1D (4 banks × 2). |
| O-6 | Clearing codes (`04`) was added at the owner's request (2026-12-02). It is sent only by the "Clear codes" button, after a confirmation that says what goes with the codes: freeze frames, test results, readiness of every monitor [EC p. EC-82, EC-136]; and how the manual does it: ignition off for 10 s, then on with the engine stopped [EC p. EC-80]. Never while live data runs; since 0.10.1 only when OBD shows 0 rpm (engine stopped); never repeated by itself, and never through the generic request path with its retry. What each ECU answered is shown: `44` cleared, `7F 04 code` refused (`22`: conditions not correct). The codes are read again right after. |
| O-5 | Mode 09 on the K-line: each answer is `49 info n` + 4 bytes; messages are joined by `n`, zero padding dropped. Mode 09 was optional before model year 2005 [J1979]: no answer is not an error. |
| O-7 | Mode 06, approved by the owner on 2026-12-04: `06 00`, then `06 20`, `06 40`… while the last bit of the previous bitmap is set, as O-3. Read by a button on the Tests tab, once; never while live data runs. Only reads what the ECU found the last time it ran each test; it starts nothing. |
| O-8 | Then `06 tid` once for every supported test ID. Each answer is `46 tid cid` + test value + test limit, 2 bytes each (ISO 9141-2 / 14230-4 form of [J1979]); bit 7 of the CID set means the limit is a minimum. The manual names the tests of the FX35 2003 by TID and CID, with the code, limit type and unit [EC p. EC-80]; it gives no scaling, so values are shown as sent, with the verdict value ≤ limit (max) or ≥ limit (min). Value and limit 0 / 0 is shown as "no data". The bytes go to a report in `Documents\Shindan\Tests`. |
| O-9 | CVN (`09 06`) when the ECU lists it but gave none at connection: on the user's request, asked again once a second for 30 s at most, until it answers. SAE J1979 lets an ECU take time to compute the CVN and a tester repeat the request meanwhile. The same read request, nothing new. |
| O-10 | At connection the program also reads PID `1C` (which OBD requirements the ECU meets) and `13` or `1D` (which oxygen sensors are fitted) when the ECU lists them, and shows them as sent; the O2 layout is no longer only guessed. Ordinary mode `01` reads (O-3). |
| L-1 | Live data polls slow values (temperatures, long-term trims, fuel system status, counters, voltages, catalyst temperatures) once after every 4 fast ones; one pass still reads every chosen value. | At about 5 requests per second on ISO 9141-2, 18 values in a plain round would update each only every 4 s. |
| L-2 | Live values come only from the ECU being read. If it does not answer a PID, nothing is shown or recorded for it — never another ECU's value in its place. A value older than 15 s (or three of its own polling intervals) is shown as "—" and no alarm uses it. If writing the recording fails, the recording stops with a message; live data goes on. | Since 0.10.1, after an outside review (2026-12-04). |
| D-1 | Codes: for each ECU the program keeps whether it answered mode 03 and mode 07. No answer is shown as "no answer, unknown", not as "no codes". When PID 01 reports a different number of confirmed codes than mode 03 returned, both numbers are shown. | Since 0.10.1. |

## 6. Values (mode 01 / 02)

Formulas from [J1979]; A, B are the first and second data bytes after `41 pid`.

| PID | Value | Formula |
|---|---|---|
| 01 | Monitor status since codes cleared | A7: lamp; A6–0: code count; B: continuous monitors (bits 0–2 supported, 4–6 incomplete); C/D: other monitors supported/incomplete (catalyst, heated catalyst, EVAP, secondary air, A/C, O2 sensor, O2 heater, EGR) |
| 03 | Fuel system status 1 / 2 | 1 open loop (cold), 2 closed loop, 4 open loop (driving), 8 open loop (fault), 16 closed loop with a sensor fault |
| 04 | Calculated load | A × 100/255 % |
| 05 | Coolant temperature | A − 40 °C |
| 06–09 | Short/long-term fuel trim, bank 1/2 | (A − 128) × 100/128 % |
| 0B | Intake manifold pressure | A kPa |
| 0C | Engine speed | (256A + B) / 4 rpm |
| 0D | Vehicle speed | A km/h |
| 0E | Timing advance | A/2 − 64 ° before TDC |
| 0F | Intake air temperature | A − 40 °C |
| 10 | Mass air flow | (256A + B) / 100 g/s |
| 11 | Throttle position | A × 100/255 % |
| 13 / 1D | O2 sensors present | bit map (2 × 4 / 4 × 2) |
| 14–1B | O2 sensor voltage; short-term trim | A / 200 V; (B − 128) × 100/128 % (B = FF: not used for trim) |
| 1F | Run time since start | 256A + B s |
| 21 | Distance with lamp on | 256A + B km |
| 2E | Commanded EVAP purge | A × 100/255 % |
| 2F | Fuel level | A × 100/255 % |
| 30 | Warm-ups since codes cleared | A |
| 31 | Distance since codes cleared | 256A + B km |
| 33 | Barometric pressure | A kPa |
| 3C–3F | Catalyst temperature | (256A + B) / 10 − 40 °C |
| 42 | Control module voltage | (256A + B) / 1000 V |
| 43 | Absolute load | (256A + B) × 100/255 % |
| 44 | Commanded equivalence ratio | (256A + B) / 32768 |
| 45, 47, 49, 4A, 4C | Throttle / pedal positions | A × 100/255 % |
| 46 | Ambient air temperature | A − 40 °C |

The program asks the ECU (`01 00`, …) and shows only what it reports. The 2003 FX35 engine ECU
reports `01 03 04 05 06 07 08 09 0C 0D 0E 0F 10 11 13 14 15 18 19 1C 21` [FX35].

## 7. Fault codes

Two bytes per code ([J1979], [J2012]): bits 15–14 the letter (P, C, B, U), then four hex digits;
`00 00` is padding. Mode 03/07 answers on the K-line carry up to three codes per message.
Generic codes (P0, P2, P34–P39) have the SAE J2012 titles in `ui/src/dtcTitles.ts`; manufacturer
codes (P1, P30–P33) are shown without a title until checked against the service manual.

## 8. Reference values

Only from the FX35 service manual of the right year, each with its page. Shown on the live data
tiles (`ui/src/reference.ts`). The manual's conditions: engine warmed up, lever in P or N, A/C
off, no load. A tile is marked when its value is out of the idle range at warm idle (400–1000 rpm,
speed 0, coolant above 70 °C).

| OBD value | Data Monitor item | Idle | Other | Page |
|---|---|---|---|---|
| `10` mass airflow, g/s | MASS AIRFLOW | 2.0–6.0 | 7.0–20.0 at 2,500 rpm | [EC p. EC-139] |
| `04` calculated load, % | CAL/LD VALUE | 5–35 | 5–35 at 2,500 rpm | [EC p. EC-139] |
| `0E` timing advance, ° | IGN TIMING (° BTDC) | 13–18 | 25–45 at 2,000 rpm | [EC p. EC-139] |
| `05` coolant, °C | COOLAN TEMP/S | — | more than 70 after warming up | [EC p. EC-138] |
| `0C` engine speed, rpm | Idle speed (basic inspection) | 650 ± 50 in P or N | — | [EC p. EC-98] |

The Readiness tab follows the manual's driving pattern for monitor readiness [EC p. EC-77…EC-79]:
cold start (coolant −10…35 °C) and idle to above 70 °C; 90 km/h, pedal released over 10 s, 90 km/h
again; steady 86–96 km/h (about 9 min on the chart of EC-78); at least 10 stop-and-go cycles to
50–55 km/h; after 17 min of running, steady 86–96 km/h with the pedal still. It only marks what it
saw in live data (speed, coolant, engine speed); whether a monitor is complete is the ECU's answer
in PID 01.

The Analysis tab and the report use these too: idle statistics against EC-98, warm engine as EC-138
defines it. Fuel-trim hints there are rules of thumb (±10 % total trim), named as such and never
presented as manual values.

Nissan manufacturer codes (P1xxx) are titled in our own short words from the facts of the same
manual: its DTC index (EC-15…EC-21) and the page each diagnosis starts on (`ui/src/nissanCodes.ts`).
The interface says which manual a title comes from.

## 9. Open questions

| Question | How to check |
|---|---|
| The FX35 engine ECU reports PID 01 = `02 06 64 20`: lamp off but **2 codes**, while modes 03 and 07 return none; **misfire and catalyst monitors not supported**, which an OBD-II car should have. Our decoding follows [J1979] byte for byte; is the ECU reporting this, or do we misread it? | Read the same car with another scanner (any ELM327 app shows readiness and the code count) and compare. Check again after a drive with the engine warm. The manual lists catalyst tests for this ECU (mode 06 TIDs 01–04, EC-80): if they answer, the catalyst monitor exists and PID 01 under-reports. |
| Does the break signal make a correct 25 ms pulse through the FTDI cable? | Not needed for the FX35 (5-baud init). Matters for cars with the fast init. |
| Does the A/T ECU answer OBD requests? | Only `10` answered on the FX35 2003 [FX35]. |
| Consult II: ECU address, service set, identifier table | Stage 3, read-only, after its own specification in this file. |
| Consult I on pins 12/13 for the other ECUs | Stage 4: needs another cable; pinout from the GI section of the manual. |

## 10. Sessions on the car

What the FX35 answered, session by session, is in `docs/DIARY.md`; the rules above cite it as
[FX35].

## 11. Consult II on the engine ECU

Stage 3. The probe below (C-1…C-6), the CID probe (C-7, §11.4) and the `AC` probe (C-8, §11.5) were approved by the owner on 2026-12-02, C-9 (§11.6) on 2026-12-03, C-10 (§11.8) and C-11 (§11.9) on 2026-12-04.
Since 0.15.0 (C-11) the blind number probes C-7, C-8 and C-9 are gone, and with them `22 hh ll`
and `AC 81 02 hh ll` from the allow-list (`crates/obd/src/consult.rs`); the test
`consult_probe_sends_only_its_list_and_obd_comes_back` checks every byte the probe sends.

The manual confirms the split: the generic scan tool talks ISO 9141 [EC p. EC-135], while
CONSULT-II has its own functions, among them a data monitor list [EC p. EC-123…134].
It also warns that CONSULT-II without its "CONSULT-II CONVERTER" may make CAN units log
communication faults [EC p. EC-125]; a K-line cable that uses only pins 4, 5, 7 and 16 does not
touch the CAN pins (6 and 14). **Unconfirmed** for every cable: check its pinout.

What we know. Consult II (Nissan DDL2) on 2002–2008 cars runs over the same K-line as OBD-II
[NDS][SCANTECH], as KWP2000 (ISO 14230) with physical addressing: tester `FC`, ECU `10`, fast init [NISPROG]. Our FX35 answered OBD-II only by ISO 9141-2 and ignored the KWP2000
fast init — but that fast init was the OBD one, to the functional address `33` [FX35]. A Nissan ECM
answering OBD by ISO 9141 and Consult II by KWP2000 has been seen before [SCANTECH].

What we do not know (**unconfirmed**, the probe below checks it): whether the FX35 ECM answers the
physical fast init; which local identifiers `21 xx` it answers and what is in them. The meaning of
any byte is taken only from a match with a value the car shows at the same moment over OBD-II
(engine speed, coolant temperature…) or from the service manual (section EC, "CONSULT-II Function",
"Reference Value in Data Monitor").

### 11.1 Probe (one button, read-only)

| # | Bytes | What for | Source |
|---|---|---|---|
| C-0 | 5.5 s of silence first, when an OBD session is open | The ECU closes the ISO 9141 session after P3max (5 s); a wake-up during it may be ignored | [9141-2][14230-2] |
| C-1 | fast init, then `81` with header `81 10 FC`; if no answer, once more from `F1` (our choice: the OBD tester address) | Start a session with the ECM | [14230-2][NISPROG] |
| C-2 | `1A 81` | ECU ID | [NISPROG] |
| C-3 | `1A 80`…`1A 9F` | Other identification records | [14230-3] |
| C-4 | `21 00`…`21 FF`, each once | Which local identifiers exist, their length and content | [14230-3] |
| C-6 | `21 00 04 01`…`21 FF 04 01`, each once (approved 2026-12-02, after §11.3) | The data request in the form nisprog sends to Nissan ECMs | [NISPROG] |
| C-5 | `82` | End the session | [14230-3] |

Each answer (positive, `7F` with its code, or none) goes into the exchange log and a report file
(`Documents\Shindan\Consult II\`), together with the OBD values read just before. Afterwards the
OBD session is opened again the way it was (K-13).
The probe runs twice: engine at idle, warm; then at about 2500 rpm. Values that move with the OBD
values in step are candidates; nothing is shown in the UI as a named value until it is matched.

### 11.2 Not sent, also in stage 3

`10` (diagnostic session change), `11` (ECU reset), `14` (clear codes), `23` (memory read by
address: needs ROM-specific addresses), `27` (security access), `2C` and Nissan `AC` (define an
identifier), `2E`/`3B`/`3D` (writes), `30` (actuator control), `31`–`33` (routines), `34`–`37`
(programming). Active tests from the manual ("ACTIVE TEST") come only after their own specification
and the owner's approval.

### 11.3 What is known so far [FX35]

The ECM answers the physical fast init from `FC` (key bytes `5D 8F`) and `1A 81` (its ID, the same
text as the OBD calibration ID), but refuses every `21 00`…`21 FF` with `7F 21 12`: invalid
format, not an unknown service. Hence C-6. Details in `docs/DIARY.md`.

### 11.4 C-6 and what comes next

C-6 on the FX35: identifiers `00`…`05` answer four bytes that do not change with engine speed or
temperature; everything above `05` is refused (`docs/DIARY.md`, evening of 2026-12-02). They are
not live values.

Other people's logs of Nissan ECMs of these years show how live values are read: by a two-byte
common identifier (CID), put into identifier `81` with the Nissan service `AC` and field type `02`,
then read with `21 81 04 01` [RRFORUM][PCCAR]; a tool also checks service `22`
(readDataByCommonIdentifier, ISO 14230-3) with `22 11 00` first [RRFORUM]. Seen CIDs: `1101`,
`130D` (engine), `1500` (refused by an ABS unit). What each CID means is not in those sources.

**Approved 2026-12-02, on the allow-list since 0.6.0:**

| # | Bytes | What for | Source |
|---|---|---|---|
| C-7 | `22 10 00`…`22 15 FF`, each once | Which CIDs the ECM answers directly, and their length. Pure read (ISO 14230-3) | [RRFORUM][14230-3] |

About 1536 requests, three to four minutes; a separate button, so the short probe stays short.
The CIDs that answer are read twice more in the same session, so values that move show in one
report. In the report, a run of the same refusal is one line with its range and count.
Meanings come only from a match with OBD values read at the same moment, or with the CONSULT-II
data monitor list [EC p. EC-127…134], tried at idle and at 2000–2500 rpm. If `22` is refused,
the next draft is `AC 81 02 hh ll` + `21 81 04 01`, which makes the ECU remember identifier `81` in
its RAM until the session ends: not a write to its memory, but not a pure read either, so it gets
its own approval.

### 11.5 C-7 and the `AC` route

C-7 on the FX35: all 1536 CIDs refused with `7F 22 12`, at idle and at 1600 rpm (`docs/DIARY.md`).
What is left is the way the logs show [RRFORUM][PCCAR]: put a CID into identifier `81` with the
Nissan service `AC`, field type `02`, then read `21 81 04 01`.

`AC` is not a pure read: the ECU keeps the definition of identifier `81` in its RAM (until the
session ends or the ignition goes off, **unconfirmed**). It writes nothing to the ECU's memory and
moves nothing in the car. Field type `83` (a memory address [NISPROG]) stays forbidden: it reads
memory by address, which needs a ROM map we do not have.

**Approved 2026-12-02, on the allow-list since 0.7.0:**

| # | Bytes | What for | Source |
|---|---|---|---|
| C-8 | `AC 81 02 hh ll` for `hh ll` = `1000`…`15FF`, one at a time; after each accepted (`EC 81`) one `21 81 04 01` | Which CIDs the ECM gives through identifier `81`, and their length | [RRFORUM][PCCAR] |

Only identifier `81`, only field type `02`, one CID per definition, nothing else in the `AC`
message. A refused definition is skipped. The answered CIDs are read twice more (define again,
read), as in C-7. About 1536 definitions, six to eight minutes; the session ends with `82`.

Since 0.7.1, after the first run on the FX35 (the engine stalled at idle halfway through,
`docs/DIARY.md`; the cause is not known):

- C-8 starts only when OBD shows 0 rpm: ignition on, engine off. If an unknown CID makes the ECU
  restart, a running engine stalls; a stopped one loses nothing.
- Every number probe (C-7, C-8) stops by itself after two requests in a row without an answer
  (each already repeated once): the ECU may have restarted. The report names the last request.
- It can be stopped from the program and started from any CID `1000`…`15FF`. The report is
  written whatever the end: complete, stopped, ECU silent, port error.

No new bytes: the allow-list is the same.

### 11.6 C-9: `22` with the Nissan tail

Two public captures fit what we saw [PCCAR]. A Multitronics trip computer reads a Nissan ECM
with `22 11 01 04 01` → `62 11 01 8A`: service `22` with the same `04 01` tail that made `21 xx`
answer on the FX35 (C-6, §11.3). Our C-7 sent `22 hh ll` without it and got `7F 22 12`, "invalid
format". A TECU III capture on another Nissan with the same key bytes (`5D 8F`) defines
`AC 81 02 11 01 02 11 03 02 12 01` and reads `21 81 04 01` at idle, which supports C-8 (§11.5).
The checksums of every frame in both captures add up. Which CIDs these are on the FX35 is
**unconfirmed**: a CID gets a name only after a match with OBD or the manual.

**Approved 2026-12-03, on the allow-list since 0.8.0:**

| # | Bytes | What for | Source |
|---|---|---|---|
| C-9 | `22 hh ll 04 01` for `hh ll` = `1000`…`15FF`, one at a time | Which CIDs the ECM reads directly, and their length | [PCCAR] |

Pure reads: nothing is defined. The answered CIDs are read twice more. Like C-8 it runs only with
the engine off (0 rpm over OBD), stops by itself when the ECU goes quiet, can be stopped and started
from any CID, and always writes its report. Three to four minutes; the session ends with `82`.

### 11.6a What C-9 found (2026-12-04)

`22 hh ll 04 01` answers on the FX35 ECM (`docs/DIARY.md`, 2026-12-04): `11xx` with 1 byte, `12xx`
with 2 bytes; `10xx` all refused (`7F 22 10`). `AC` + `21 81 04 01` gives the same values.

**CIDs that restart the ECM: `12AF`, `12BF`, `12DF`**, and since 0.14.3 also `12E8 12EC 12F4 12FC
1456 1466 1486 148F 1493 149B 14A3 14AB 14B3 14BB 14C3 14CB 14D3 14DB 14E3 14EB 14F3 14FB` (the
tables past `12E0` and `1455`: every fourth or eighth CID, 2026-12-04 evening). Reading them makes the ECM stop answering and
boot again (the fuel pump primes); with the engine running it stalls (2026-12-02). They are refused
by the allow-list in every form (`consult::RESTARTS_ECU`) and left out of every probe. If a probe
still meets a restart (two requests without an answer), the first of the two is taken as the cause:
it is recorded and skipped, the probe waits 3 s, wakes the ECM again and asks the second one again —
at most 5 times per run; the report lists them. Number probes still run only with the engine off.

### 11.8 C-10: live data

**Approved 2026-12-04, on the allow-list since 0.14.0.** The "Live data" tab of the Consult II mode
reads the CIDs the user ticks, in turn, with `22 hh ll 04 01`, until Stop; then `82`, and OBD is
woken again. Only CIDs of `consult::LIVE_CIDS` — 59 that answered on the FX35 ECM with the engine off
(§11.6a) and are not in `RESTARTS_ECU` — so the engine may run: nothing unknown is read. Since
0.14.1 the list is the ECM's own: `1100`, `1120`, `1140`, `1160`, `1200`, `1220` answer 4 bytes
that read as bitmaps of supported CIDs, the way OBD PID `00`/`20` do (bit 7 of the first byte = the
next CID; the last bit = the next bitmap exists). They list 54 CIDs on the FX35:
`1101 1102 1103 1106 110A 1110 1111 1114 1115 1117 1118 1119 111A 111B 1123–1126 112B 112D 112E
1135 1138 1139 1144–1148 1150 1159 115A 1163 1201 1203 1204 1206–1209 120B 120D–1210 1219–121C
1221–1223 122A 122B` — about as many as the Data Monitor items of the manual. The 5 others in the
list (`1107`–`1109`, `1136`, `1137`) answered too and stay as candidates. Three
requests in a row without an answer end it with a message. The bytes go to `Consult II\<time>
live.csv` (`t_ms;cid;data;status`; since 0.16.2 refusals and silences are rows too, with an empty
`data`, so gaps stay in the recording). Each value is shown with its bytes and its status: checked against OBD
on this car, a candidate formula from another Nissan, or bytes of unknown meaning (§11.7).

### 11.9 C-11: only what the bitmaps list

**Approved 2026-12-04, since 0.15.0.** The blind number probes asked every CID of `1000`…`15FF`;
past `12E0` and `1455` that restarted the ECM every 4 or 8 CIDs (22 times in one evening, the fuel
pump priming each time). They are replaced by one probe, engine off only (rpm 0 by OBD first):

| # | Bytes | What for |
|---|---|---|
| C-11a | `22 1x 00 04 01` for `x` = 0…5 | The first bitmap of each chain |
| C-11b | `22 1x y0 04 01` while the last bit of the previous bitmap is set, within the same `1x` page | The rest of the chain |
| C-11c | `22 hh ll 04 01` for each CID a bitmap lists, not in `RESTARTS_ECU`; the ones that answer twice more | The values |

A bitmap is read like OBD PID `00`: four bytes, bit 7 of the first one is the CID after the bitmap,
the last bit says whether the next bitmap exists. Nothing a bitmap does not list is asked. A CID
that restarts the ECM anyway is handled as before (§11.6a). The report lists the CIDs the bitmaps
gave.

`15xx` (research of 2026-12-04): RomRaider's Nissan K-line logger and TECU's ECU reports treat it
as one more live-data family with the same bitmaps (`1500`, `1520` … `15E0`), but no source names
any `15xx` CID, its length or scaling, and five older Nissan K-line ECUs listed none. The FX35 has
never been asked `22 15 00 04 01` (the C-7 refusals were the short form). C-11 asks `1500` once; a
chain is followed only within `15xx`. A valid bitmap would be a new lead, a zero bitmap or a refusal
closes the question for this ECM. Nothing is added to C-10 for `15xx` before that.

**Answered 2026-12-05.** `1500` → `7F C0 00 00`: `1502`–`150A`, nine CIDs, last bit 0 (no `1520`).
Each answered `62` with two bytes, the same three times, engine off, nothing restarted:
`1502` `01 09`, `1503` `00 FF`, `1504` `10 3F`, `1505` `00 09`, `1506` `00 FF`, `1507` `00 3F`,
`1508` `01 09`, `1509` `00 3F`, `150A` `00 FF`. The second byte looks like the `13xx` support mask
(`1504` `10 3F` has the bytes of `130D` with the brake released). Meaning unknown; C-10 reads them
since 0.21.0 (105 CIDs), shown as bits like `13xx`.

C-10 now also reads the 42 CIDs of `1300` and `1400`. Since 0.16.2 it reads only what the ECM lists:
the five that answered without being listed (`1107`–`1109`, `1136`, `1137`) are out, 96 in all. An
answer of the wrong length (11xx and 14xx: 1 byte; 12xx and 13xx: 2) is shown as invalid, a value
older than three rounds of the list is not shown, and `14xx` is shown as bytes.

### 11.10 C-12: the transmission ECU, first look

**Approved 2026-12-04, since 0.18.0.** The 2003 FX35 manual gives the TCM its own CONSULT-II K-line
wire (TCM terminal 4, AT-70, AT-107). Nissan DataScan II addresses the TCM at `18`; a Navara D40
owner reached it at `18` from `FC` with a KKL cable and got key bytes `5D 8F`. None of this is
confirmed on the FX35. One probe, engine off (rpm 0 by OBD first):

| # | Bytes, to `18` | What for |
|---|---|---|
| C-12a | fast init, `81` from `FC`, then from `F1` | Does the TCM answer, with which key bytes |
| C-12b | `1A 81` | ECU ID |
| C-12c | `22 11 00 04 01`, `22 12 00 04 01`, `22 13 00 04 01` and their chains | The TCM's own CID lists |
| C-12d | `22 hh ll 04 01` for each CID listed, the ones that answer twice more | The values, engine off |
| C-12e | `82` | End |

Its own allow-list (`consult::is_allowed_tcm`): only these forms, `11xx`–`13xx`. Unlike the ECM
probe, it stops at the first two silences in a row: no TCM restart is gone past. No live data, no
`AC`, no fault codes before the first run shows what the TCM answers. A Navara D40 map (`1103`
output speed, `1104` turbine speed, `1106` front carrier, `1108` converter slip, `110B`/`110C` ATF
temperatures, A − 40 °C) is a lead to check against the run, not a formula to use.

### 11.11 C-13: ABS/VDC and AWD, first look

**Since 0.19.0.** The same probe as C-12 (`consult::Kind::Unit`, the same allow-list
`consult::is_allowed_unit`, `11xx`–`13xx` only, stop at the first silence), at two more addresses:
ABS/VDC `28` and AWD `22`. A 2003 FX35 owner read the ABS part number with NDS II over K-line
(Nisscan forum, 2013); NDS II uses `28` from `FC`; the factory transfer manual gives the AWD ECU its
own CONSULT-II K-line terminal (TF-41), and a Murano Z50 logger reads it at `22`. None is confirmed
on this car.

Stricter than C-12: the car must stand (OBD `0D` = 0) as well as the engine be off. The factory
manual warns that diagnosis may light the ABS, VDC OFF and SLIP lamps (BRC-40), and another Nissan
manual says its ABS suspends control during diagnosis: so never while moving, no live data, no
fault codes, no `AC`, no repeated wake-ups. The lamps go out after switching the ignition off and on.

Leads to check against a run, not formulas to use: AWD `1110` ETS SOLENOID, 1 byte × 0.02 A (Murano
logger); TF-42 gives about 2.0 A in its stated condition. Wheel speeds, steering angle, yaw,
accelerations and brake pressure are named in the manual (BRC-44…46, TF-42, 45) without CIDs.

### 11.12 Since 0.20.0: stop at the first anomaly; research mode

After the request-safety review of 2026-12-04 (`docs/DIARY.md`): a read can restart an ECU, so

- **Every Consult II exchange is checked**: an answer counts only from the ECU asked, with the positive
  service (request + 40) and, for `21`/`22`, the echoed identifier; a refusal must name the request's
  service. A garbled exchange is not repeated.
- **The first silence or invalid answer ends everything**: no wake-up, no retry, no `82`, no OBD
  wake-up after it; the connection closes and the user connects again after 10 s with the ignition
  off. The request is recorded as the suspect. The old "skip and go on" after an ECM restart (up to
  5 per run) is gone.
- **Live data (C-10)** reads only after `1A 81` names an ECU the list is verified on (`1CG071`); a
  refused CID is dropped from the run; the first silence ends it as above.
- **Since 0.28.0 live data (C-10, C-14, C-15) reconnects instead.** Its lists were read hundreds of
  times on the car; the one bad answer seen while driving (TCM, 2026-12-06) was a glitch, and the
  next runs had none. After a silence or invalid answer the session is opened again without `82`
  (pause, wake-up, `1A 81` ID check), up to three tries; more than five reconnects within a minute,
  or a failed one, stop the run, and the program returns to OBD-II. The gap is recorded in the CSV.
  Probes (C-11…C-13 and research sweeps) keep the strict rule above: there a silence may mean a
  request restarted the ECU.
- **Every probe** needs zero engine speed (two OBD bytes, any raw value above 0 counts as turning); the
  other units also zero speed (exactly one byte).
- **Normal mode** sends only: `1A 81` and `21 00`…`21 05 04 01` (the short probe; those six answered
  on the FX35), the C-11 bitmaps and what the ECM lists, the C-12/C-13 bitmaps of the other units
  (not what they list), C-10 live data. Other units are woken from `FC` only.
- **Research mode** (a switch on the probe tab, off at each start, with a warning) adds the original
  short sweep (`1A 80`…`1A 9F`, `21 00`…`21 FF`, `21 00`…`21 FF 04 01`) and reading what the other
  units list (each three times). The same stop at the first anomaly holds there.

### 11.13 What the other units answered (2026-12-05)

First run of C-12/C-13 on the FX35, engine off, ignition on, car standing in P. All three answered
from `FC`; reading what they list (research mode, three passes each) restarted nothing.

| Unit | Address | Key bytes | `1A 81` | Bitmaps | Listed CIDs |
|---|---|---|---|---|---|
| Transmission (TCM) | `18` | `5D 8F` | `00` `CL101` | `1100` `FF FF FF FF`, `1120` `FF FC 00 30`, `1200` `FE 00 00 01`, `1220` `00 03 FF C0`, `1300` `FF EB 80 01`, `1320` `C0 00 00 00` | 83: `1101`–`111F`, `1121`–`112E`, `113B`, `113C`; `1201`–`1207`, `122F`–`123A`; `1301`–`130B`, `130D`, `130F`–`1311`, `1321`, `1322` |
| ABS/VDC | `28` | `6D 8F` | `02` `CG100` | `1100` `F8 00 0B 40`, `1200` `C1 BF 00 00`, `1300` `EF CB 60 00` | 33: `1101`–`1105`, `1115`, `1117`, `1118`, `111A`; `1201`, `1202`, `1208`, `1209`, `120B`–`1210`; `1301`–`1303`, `1305`–`130A`, `130D`, `130F`, `1310`, `1312`, `1313` |
| AWD | `22` | `5D 8F` | `00` `CG100` | `1100` `84 BF 00 00`, `1200` `FF 80 00 00`, `1300` `FC 00 00 00` | 24: `1101`, `1106`, `1109`, `110B`–`1110`; `1201`–`1209`; `1301`–`1306` |

The ECM's own `1A 81` is `1CG071` (six ASCII characters); the units give a first byte (`00`/`02`) and
five characters. Lengths as on the ECM: `11xx` one byte, `12xx` and `13xx` two; the `13xx` pairs
look like the ECM's (A = states, B = mask). The first AWD wake-up got no answer (only the cable's
echo); the next one, two minutes later, did.

Observations, nothing named yet:

- **TCM.** `1111`–`1114` repeat as `1117`–`111A` and `110B`–`110E` as `112B`–`112E`, byte for byte:
  probably the same items in two Data Monitor screens. `110B` `41`, `110C` `44` (the Navara lead calls
  `110B`/`110C` ATF temperatures, A − 40 °C: that would be 25/28 °C with the engine just stopped at
  70 °C coolant; not checked). `1112` `99`, `1113` `94`, `1114` `9C` sit near the ECM's `1103` `92`
  (BATTERY VOLT candidate, ×0.08 V = 11.7 V): one more voltage lead. `1203`, `1204`, `1206`, `1207`
  are negative as signed 16-bit (−480…−258), `1202` 403, `1205` 295, `122F`–`123A` zeros.
- **ABS/VDC.** `1209` was `FF FF` in the first pass and `00 00` in the next two. `1118` `94`.
- **AWD.** `1106` `5F`, `110B`/`110C` `F8`, `110E` `FE`, `110F` `FF`; `12xx` all zeros at a stand.

Next, each with a written request first: the same lists with the engine running and with the car
moving (wheel speeds, ATF temperature, AWD current should change), which needs a unit live mode
(§11.14).

### 11.14 C-14: live data from the TCM and AWD ECU, car standing

**Approved 2026-12-05, since 0.22.0.** Research mode only (the switch of §11.12). The C-10 loop,
pointed at one of two other units:

| # | Bytes | Rule |
|---|---|---|
| C-14a | fast init to `18` (TCM) or `22` (AWD), `81` from `FC` only | before it: OBD `0D` exactly one byte, 0 km/h; the engine may run |
| C-14b | `1A 81` | must be `CL101` at `18`, `CG100` at `22`; anything else: `82`, close, nothing read |
| C-14c | `22 hh ll 04 01`, the chosen CIDs in turn | only the unit's own list (`consult::TCM_LIVE_CIDS`, 83; `AWD_LIVE_CIDS`, 24: exactly what each listed on 2026-12-05) and `consult::is_allowed_unit` |
| C-14d | `82` | at Stop, only on a healthy session |

The same safety as C-10 since 0.20.0: an answer counts only from the unit asked and for the CID
asked; the first silence or invalid answer ends everything (no `82`, no OBD wake-up, the connection
closes); a refused CID is dropped from the run. Values are shown as bytes (11xx, 12xx, with the
decimal as a lead) and bits (13xx); nothing is named before it is seen to follow something on the
car. Recorded as `Consult II\<time> TCM live.csv` / `AWD live.csv`, same columns as C-10.

Not in C-14: the ABS/VDC (BRC-40: diagnosis may suspend ABS control; waits for its own step), the
car moving (the standing check is made once, at the start: driving off during the run is not
detected, the interface says to stand in P), fault codes, `AC`, anything outside the lists.

Since 0.31.0 the named CIDs of the TCM and AWD lists are offered outside research mode as well;
the unnamed ones stay in research mode. The requests and lists are the same.

### 11.16 C-15: C-14 while driving

**Approved 2026-12-05, since 0.25.0.** C-14 without the standing check: the TCM and AWD ECU may be
read with the car moving. Nothing else changes: research mode only, the same lists, ID check,
allow-list and stop at the first silence or invalid answer (the connection then closes; the car is
not affected, the ECU keeps working on its own).

Why only these two: the factory manuals and the research of 2026-12-05 report no TCM or AWD function
held back while a tester reads them (AT-110 describes self-diagnosis running live with the screen
open). The ABS is different: BRC-40 says its lamps light during communication, and another Nissan
manual (Almera 2003, BR-110) says ABS/TCS/ESP control is suspended in data monitor mode. So the ABS
has no live list and none is planned for driving.

Operating rule, in the interface: a passenger holds the laptop, the driver does not look at the
screen; if a warning lamp lights, stop reading.

### 11.17 Research of 2026-12-06 (round 2)

Shown as candidates since 0.29.0; none checked on the car.

- **ECM freeze frame (14xx).** A public K-line definition for the Nissan ECM at address 10 (TECU III
  `0-EFI-00`) has a freeze-frame table, and a 2010 Note engine capture shows `1401`/`1402` as the
  high and low byte of the stored code (the low byte can stay stale). `1403`/`1404` fuel system
  (01 OL warm-up, 02 CL, 04 OL load, 08 OL fault, 10 CL fault), `1405` load A × 100/255 %, `1406`
  coolant A − 40 °C (not A − 50 as live `1101`), `1407`–`140A` long/short trims A × 200/256 % (100 =
  no correction), `140B`/`140C` engine speed A × 64 + A / 4 rpm, `140D` speed A km/h, `1410` base
  fuel A / 8 ms, `1411` intake air A − 50 °C; `1412`–`141D` unnamed. EC-72…73: one snapshot, MIL-on
  data replaces first-trip data. Check: read the 14xx set once a code is confirmed.
- **ECM** `1163` INT/V TIM (B2), A / 2 − 64 °CA (as `1135`); `120B` "current DTC" (encoding unknown);
  `1504` b0/b1 HO2S2 DIAG2 (B1/B2) completion (1 = done). `1145`, `1159`, `115A`, `1310` unnamed.
- **TCM** `1301` b0–b3 = PNP SW 1–4: the Murano CVT manual's truth table (CVT-80…82) gives exactly
  the patterns seen (P 0, R 1+4, N 1+2, D all) and AT-127 names four PNP switches; marked seen.
  `130A` groups P and N as AT-127 does. AT-351 ratios 3.540, 2.264, 1.47(1), 1.000, 0.834 match
  `111C` / 64 (the report prints 3rd as 1.417, most likely a transposition). `1202`–`1207`,
  `122F`–`123A`, `113B`, `1306`, `1308`, `1311`, `1321`, `1322`: no source.
- **AWD** no K-line map anywhere. TF-42 fits `1301` b5 (ETS ACTUATOR relay: off engine stopped, on
  running), `1302` (ENG SPEED SIG, RUN from 400 rpm), `1106` (battery, 10–16 V). TF-29/31: the AWD
  ECU receives "ABS operation" and "VDC operation" over CAN, not "TCS operation": `1305` b3/b5 are
  shown as ABS/VDC signals, unnamed which is which.
- **Fault codes of the TCM, ABS, AWD**: still no capture. Nissan's own read service `A3` → `E3`
  count + records is captured on two engine ECUs (3-byte records: code + an unknown byte) and a
  headlamp-leveling unit (2-byte records), so the record size varies by unit. A commercial tool
  (hobDrive 1.6.8/1.6.15) lists "Nissan ABS DTC (KWP)" and "Infiniti AT S50"; no bytes published.

### 11.18 C-16: reading fault codes with `A3`

**Approved 2026-12-06, since 0.30.0.** Research mode only, ignition on, engine off, car standing (the probe
gates), probe rules (stop at the first anomaly, no retry).

| # | Bytes | Rule |
|---|---|---|
| C-16a | ECM `10`: `1A 81`, then `A3` once, `82` | first, because OBD `03`/`07` read just before gives the answer to compare (P0327 pending on 2026-12-06) |
| C-16b | TCM `18`, AWD `22`, ABS `28`: `1A 81` (ID as in C-14), `A3` once, `82` | only after C-16a matched OBD |

The reply must be `E3` + count + records whose length divides evenly (2 or 3 bytes each), or a
refusal `7F A3 xx`; anything else is kept as raw bytes and nothing more is sent. Codes are shown with
the SAE J2012 conversion and the names from AT-5…6, BRC-41…43, TF-44. Never sent: `14` (clear) in any
form, `17`/`18` or any other service.

### 11.19 Research of 2026-12-08 (round 3): ETS coupling current and torque

Question: can the share of torque at the front axle be shown from `1110` ETS SOLENOID? Answer: no.
The report is kept privately; only facts with pages here.

- TF-25, figure SDIA1844E: coupling torque rises in a straight line with current, from the origin,
  with no numbers on either axis. The same figure appears in the Murano, M, G and even a 2015 Rogue
  manual: a generic drawing. No N·m per ampere, no maximum torque, no current for 50:50 anywhere.
- Coupling: transfer ETX13B (TF-61), electric controlled coupling 38760-CG000 (later 38760-CG01A,
  ITB10-002, shared with AWD G35 and M). Supplier and torque rating unknown.
- Reference values, MY2003 FX TF: ETS SOLENOID about 2.0 A under the LOCK test with the pedal pressed
  (TF-42, TF-51, TF-59), 0.000 A with the pedal released (TF-56); coil about 2.45 Ω (TF-46, TF-60);
  monitored current within about ±10 % of the command (TF-46). The 2004–2007 FX manuals give 0–2.4 A
  with the pedal pressed (TF-21/27–30). Most seen on this car: 2.2 A.
- TF-42 also: four wheel speeds about the speedometer when driving (agrees with the GPS check of
  2026-12-07); ENG SPEED SIG STOP below 400 rpm, RUN above; ETS ACTUATOR OFF with the engine
  stopped, ON running; battery 10–16 V; DIS-TIRE MONI in steps 0–4, 4–8, ≥ 8 mm. TF-45: LOCK switch
  not fitted, mode always AUTO.
- A front share would need, besides a real torque-versus-current map, the torque fed to the
  transfer (engine torque × converter ratio × gear) and whether the coupling slips; with the
  coupling locked the current only bounds the torque. AT-115 lists TCM monitor items ENGINE TORQUE,
  ENG TORQUE D, INPUT TRQ S, INPUT TRQ L/P (N·m): leads for the unnamed TCM bytes, not checked.
- AT-351 gives 3rd gear 1.417, the April 2003 specification sheet 1.472; the program shows the
  measured ratio (`111C`), so the difference does not matter here.

Since 0.32.3 the AWD view says only whether current is applied and shows amperes; it no longer says
that the coupling sends torque forward.

At the owner's request (0.33.0) the view also shows a rough front : rear figure, always tagged as an
estimate: front ≈ 50 % × `1110` / 2.0 A, at most 50 %. Each step has a page (TF-25 proportional,
TF-42 about 2.0 A in LOCK, TF-26 LOCK = direct 4WD, 50:50), the combination does not; it ignores
load and slip, so it shows when and how much the ECU brings in the front, not the torque split.

### 11.20 C-18: ABS/VDC live data, car standing only

**Approved 2026-12-08, since 0.35.0.** Research mode only. The same opening as C-14: wake from `FC`,
`1A 81` must name `CG100`, then `22 hh ll 04 01` only for the 33 CIDs the unit listed itself (§11.13),
`82` at the end.

- Before anything goes to the ABS: OBD `0D` must read 0 km/h; otherwise nothing is sent.
- Any of `1102`–`1105` (believed to be the wheel speeds, A km/h) above 0 ends the run at once, with
  `82`. No reconnect for the ABS: the first bad answer ends the run.
- BRC-40: the lamps light while a tester talks to the unit; the Almera manual says ABS/TCS/ESP control
  is suspended in data monitor mode. The interface says so and asks for an ignition off/on before
  driving.
- Names and formulas from the research of 2026-12-08 (a commercial profile for a Nissan K-line ABS at
  `28`, BRC-36…46), all candidates: `1102`–`1105` wheels FL, FR, RL, RR (A km/h); `1115` accelerator
  A × 0.5 %; `1117` lateral S8 × 0.19 m/s²; `1118` supply A × 0.078 V; `111A` longitudinal
  A × 0.01 − 1.28 g; `1201` U16 × 6.25, `1202` U16 × 3.125 rpm; `1208` steering S16 × 0.1°; `1209`
  pressure S16 × 0.3255 (unit unknown); `120C`–`120F` wheel rpm U16 × 1365/32768; `1210` yaw
  S16 × 0.2715 °/s; `1307` gear (A & 7) + 1; switches `1301`, `1302` (valves), `1303` (lamps, relays,
  stop lamp, VDC OFF), `1306` (operation and failure of EBD/ABS/TCS/VDC), `1308`, `1309` b7 cranking,
  `130D`, `130F` lever one-hot, `1310`, `1312`, `1313`. Sanity on the stationary bytes of 2026-12-05:
  `1118` 94 → 11.5 V, `111A` 80 → 0 g, `1208` 00 0A → +1.0°.

Car test (standing): turn the wheel lock to lock (`1208`, ±756° in BRC-36), press the brake (`1209`,
`1303` b1), with the engine off press the accelerator (`1115`), with the engine running shift
P-R-N-D on the brake (`130F`, `1307`, `1308`), press VDC OFF (`1303` b5/b6), compare `1118` with a
multimeter and `1202` with the tachometer. Note whether the lamps light when the session opens.

### 11.21 C-19: clearing fault codes over Consult (TCM, AWD, ABS)

**Approved 2026-12-08, since 0.35.0.** Research mode, after reading the codes, with a confirmation.
One session: wake, `1A 81` (`CL101` / `CG100`), `A3`, `14` once, `A3`, `82`. `14` alone is the only
form seen on a Nissan K-line ECU (research of 2026-12-08: `81 10 FC 14 A1` → `81 FC 10 54 E1`); no
group, no `14 FF 00`, no retry. Success only with `54`; `7F 14 xx` is shown as it is. `14` goes only
after a positive or negative answer to the first `A3`; the second `A3` only after an answer to `14`.
Not for the ECM: OBD `04` clears it.

Conditions, checked over OBD before anything is sent: the car standing (`0D` = 0); the TCM with the
engine stopped (AT-50, rpm 0); the ABS and AWD ECU with the engine running after a restart (BRC-40,
TF-44, rpm ≥ 400). The report (`… UNIT clear.txt`) keeps the codes before, the answer to `14` and the
codes after. Unknown: whether clearing the TCM also resets its shift adaptation. After the ABS or AWD
ECU the manual asks for about a minute at 30 km/h and the lamps out.

Work Support (idle air volume learning, self-learning clear) stays out: no bytes are known for
`1CG071`, and both write to the ECU.

### 11.15 TCM, ABS and AWD: candidates from research of 2026-12-05

Not checked on the FX35; shown as candidates in C-14 since 0.23.0 (`ui/src/consultCids.ts`).

**Sources.** The public TECU III archive (N3LINE, v3.7.0.41, database 3.7.0.40) holds plain
definition files for the Nissan A/T ECU (address `18`) and ABS ECU (`28`), tester `FC`, 10400 baud,
`22 hh ll 04 01`: the same form and addresses as this car; generic, no calibration named. Its AWD
profile is Consult I (registers, 9600 baud) and does not apply. AWD `1110` from a Murano Z50 logger
(CVTz50). Data Monitor names: AT-113…115, BRC-44…46, TF-42/45. A Navara D40 owner report agrees on
`1103`, `1104`, `1106`, `1108`, `110B`, `110C`.

**TCM** (A = the byte, 1 byte unless stated): `1101` VHCL/S SE·A/T, `1102` VHCL/S SE·MTR, A km/h;
`1103` OUTPUT REV, `1104` TURBINE REV, `1105` F SUN GW REV, `1106` F CARR GR REV, `1107` ENGINE
SPEED, A × 32 rpm; `1108` TC SLIP SPEED A × 2 (sign unknown); `1109` ACCELE POSI A × 62/255, `110A`
THROTTLE POSI A × 0.5 (relation to the manual's x/8 unknown); `110B`/`110C` ATF TEMP 1/2 A − 40 °C;
`110D`/`110E` ATF TEMP SE 1/2 A × 0.02 V; `110F` battery A × 0.08 V; `1110`–`1115` commanded currents
(TCC, line pressure, I/C, FR/B, D/C, HLR/C) and `1116`–`111B` the same measured, A × 0.65/128 A;
`111C` GEAR RATIO A × 0.125; `111D`–`111F`, `1121`–`1123` calibration IDs; `1124` TRGT GR RATIO
A × 4/256; `113C` VEHICLE SPEED A km/h. Bits: `1302` ATF pressure switches 1–6 (b3 = switch 4, not
in the FX35 manual); `1303` manual mode b0, non-manual b1, up b2, down b3; `1304` ASCD cruise b0, OD
cut b1, power shift b2, brake b3, hold b4, OD continue b5, 1st position b6; `1305` TCS b0–b2, ACC b3,
b4, ABS b5; `1307` position indicators P b0, R b1, N b2, D b3, 4 b4, 3 b5, 2 b6, 1 b7; `1309` on/off
solenoid b0, starter relay b1, back-up lamp b2, starter relay monitor b5, on/off solenoid monitor b7.
Numbers, not bits: `130B` GEAR A + 1, `130D` NEXT GR POSI, `130F` SHIFT MODE, `1310` MANU GR POSI.
`130A` SLCTLVR POSI does not fit the bytes seen (`84 FF`): left as bits. No source for `1125`–`112A`,
`112B`–`112E` (the bytes of `110B`–`110E`), `113B`, all `12xx`, `1301`, `1306`, `1308`, `1311`,
`1321`, `1322`.

**ABS** (no live data yet): `1101` adjustment complete b7; `1102`–`1105` wheel speeds FL, FR, RL, RR,
A km/h; `1115` accelerator A × 0.5 %; `1117` side G S8 × 0.19 m/s²; `1118` battery A × 0.078 V; `111A`
decel G A × 0.01 − 1.28 g; `1201` U16 × 6.25 and `1202` U16 × 3.125 rpm (engine speed, two
variants); `1208` steering angle S16 × 0.1°; `1209` pressure sensor S16 (scale uncertain); `120B`
vehicle speed output U16; `120C`–`120F` wheel rpm FR, FL, RR, RL, U16 × 1365/32768; `1210` yaw rate
S16 × 0.2715 °/s; bits `1301`/`1302` valves, `1303` lamps and relays (b7 named twice in the source),
`1305` torque requests, `1306` EBD/ABS/TCS/VDC active and fail, `1307` gear (A & 7) + 1, `1308` N b0,
P b1, decel G b2/b3, reverse b6, `1309` cranking b7, `130D` fluid level b1, parking brake b2, `130F`
selector one-hot (01 P, 02 R, 04 N, 08 D, 10 4, 20 3, 40 2, 80 1), `1310` 4WD mode (A & 0C), `1312`
CV1/CV2/SV1/SV2, `1313` 2WD/4WD b2.

**AWD:** `1110` ETS SOLENOID A × 0.02 A. Nothing else.

**Driving (2026-12-06, `docs/DIARY.md`).** Checked: TCM `1103` OUTPUT REV and `1104` TURBINE
REV (equal in 4th; ratio 2.24, 1.48, 1.00, 0.83 in 2nd–5th), `130B` GEAR (A + 1), `111C` GEAR RATIO
= A / 64 (not × 0.125). `113C` follows `111C`, not a speed. `1108` signed. `1303` b2/b3 up/down.
`1301` b0–b3 range switch contacts (P 00, R 09, N 03, D 0F). `1121`–`112E` repeat `1101`–`110E`.
AWD `1202`–`1205` behave as the four wheel speeds (scale not checked), `1110` rises on hard starts,
`1109` follows the throttle, `1301` b4 drops while braking.

**Driving (2026-12-07).** Checked: AWD `1202`–`1205` wheel speeds, U16 / 256 km/h, matched GPS
(owner's check while driving). TCM `130F` SHIFT MODE 0 in D, 4 in manual mode; `1310` MANU GR
POSI = gear chosen in manual mode, A + 1, ahead of `130B` during a shift, 0 outside manual mode;
`130D` NEXT GR POSI = target gear, A + 1 (equals `130B` when steady). `1309` b0/b7 set in manual
1st and 2nd only. `1307` b4–b7 stay 0 in manual 1st–4th.

**Seen on the FX35 (2026-12-05 afternoon, `docs/DIARY.md`).** TCM `1107` ENGINE SPEED (A × 32)
matches the ECM at idle: checked. Bits, 1 = on: `1304` b3 BRAKE SW; `1307` b0–b3 P/R/N/D; `1303` b0
manual mode, b1 non-manual; `1309` b1 starter relay (P/N), b2 back-up lamp (R). `130F` 0 auto,
4 manual. ATF temperatures and their sensor voltages move as an NTC should. `1124` follows engine
speed: the TRGT GR RATIO formula does not apply, shown as bytes. AWD `1302` b2 engine stopped, b3
running.

**Against the bytes of 2026-12-05 (engine off, P).** Supply: TCM `110F` 11.60 V, ABS `1118` 11.54 V,
ECM `1103` (×0.08) 11.68 V: three ECUs agree, a voltmeter will settle the scale. ATF 25/28 °C, sensor
voltages 2.46/2.14 V. Commanded and measured currents equal in pairs (0.52, 0.78, 0.75, 0.79 A; TCC
and HLR/C 0.015 A): explains the repeated `1111`–`1114` = `1117`–`111A`. TCM `1307` b0 (P) set,
`1303` b1 (non-manual) set, `1309` b1 (starter relay) set in P. ABS `1308` b1 (P) set, `111A` 0 g,
`1313` b2 = 4WD. None of this has been seen to change yet.

**Fault codes of these ECUs** (not implemented). The request each unit answers for its own codes is
not known: ISO 14230 offers `13`, `17`, `18` with manufacturer-specific parameters, and a captured
Nissan engine ECU answered `A3` with `E3`, count, 3-byte records (code + an unknown byte). Nothing
is tried blind. Service `14` (clear) and OBD `04` stay outside every allow-list. Code lists: TCM
AT-5…6, AT-110…113 (33 codes, `P1710` is the TCM's own ATF temperature code, `P0710` on the engine
side), ABS BRC-41…43 (42 codes), AWD TF-44 (five labels; the 2004 manual numbers them `C1201`,
`C1203`, `C1204`, `C1205`, `U1000`). A capture of a dealer tool reading them would settle it.

### 11.7 CIDs to check (not confirmed on the FX35)

What public sources say about CIDs, collected before the first C-9 run, so a report can be read
against it. **None of this is used by the program.** A row becomes a fact only after the value
matches OBD or a Data Monitor specification of [EC] on the FX35.

| Data Monitor item [EC] | CID | Bytes | Formula in the source | Evidence | Check on the FX35 against |
|---|---|---|---|---|---|
| ENG SPEED | `1201` | 2 | ×12.5 rpm | answers on the FX35, 0 with the engine off; scale not checked yet | OBD `0C` |
| COOLAN TEMP/S | `1101` | 1 | −50 °C | **matches OBD on the FX35** (79 °C both, 2026-12-04) | OBD `05` |
| VHCL SPEED SE | `1102` | 1 | ×2 km/h | CID seen in a capture (value 0) | OBD `0D` |
| BATTERY VOLT | `1103` | 1 | ×0.08 V | capture, scaling from another car | voltmeter |
| INJ PULSE-B1 / B2 | `1206` / `1207` | 2 | ×0.01 ms | forum | [EC] EC-139: 2.0–3.0 ms at idle |
| B/FUEL SCHDL | `1208` | 2 | /2048 ms | 350Z definition | [EC] EC-138: 2.5–3.5 ms at idle |
| MAS A/F SE-B1 | `1204` | 2 | /200 V | 350Z definition | [EC] EC-138: about 1.1–1.5 V at idle |
| IGN TIMING | `110A` (or `1107`…`1109`) | 1 | 110 − A ° | 350Z definition | OBD `0E`; [EC] EC-139: 13–18° BTDC at idle |
| A/F ALPHA-B1 / B2 | `1123` / `1124` | 1 | sources disagree | 350Z definition, Nissan list | [EC] EC-138: 54–155 % at 2000 rpm; OBD `06`…`09` |
| INT/V TIM (B1) / (B2) | `1135` / `1137` (`1136` on one car) | 1 | A/2 − 64 ° | 350Z definition | [EC] EC-139: −5…5 °CA at idle |
| PURG VOL C/V | `1110` | 1 | A/2 % | 350Z definition | [EC] EC-139: 0 % at idle |
| FUEL T/TMP SE | `1111` | 1 | −50 °C | 350Z definition | — |
| THRTL SEN 1 / 2, ACCEL SEN 1 / 2 | `120F` / `1210`, `120D` / `120E` | 2 | /200 V | Nissan service `22` list (CAN) | OBD `11` |
| INT/A TEMP SE | `1106` | 1 | −50 °C | **matches OBD on the FX35** (33 vs 32 °C) | OBD `0F` |
| MASS AIRFLOW | `1209` | 2 | ×0.01 g/s | **same raw bytes as OBD on the FX35** (`00 5B`) | OBD `10` |

A second research pass (2026-12-04) mapped the 54 CIDs the ECM lists itself to public sources: the
OBDb definitions for the 350Z and Murano (CAN, experimental; facts only, the data is CC BY-SA 4.0),
the Nissan "service 22" list on Pelican, the CVTz50 K-line logger (`22 … 04 01`, same formulas for
`1101`, `1102`, `1201`, `1206`), and RomRaider's Nissan logger, which reads the same `1100`/`1120`/…
bitmaps the same way. Added candidates, each to be checked here: `110A` IGN TIMING (110 − A),
`1117` CAL/LD VALUE (A×100/255), `1115` EVAP SYS PRES (A/50 V; 4.20 V engine off fits [EC] EC-138
1.8–4.8 V), `1138`/`1139` INT/V SOL (A×25/64 %), `111A` HO2S2 (B1) (A/100 V), `1203` TRVL AFTER MIL
(km), `1223` AC PRESS SEN (U16/200 V), `122B` SET VHCL SPD (U16×9/160 km/h), `1114` fuel level, `112D`
timing correction. Engine off, the pedal and throttle candidates fit the manual: ACCEL SEN 1/2 0.645 /
0.720 V (EC-138: 0.5–1.0 / 0.3–1.2 V released), THRTL SEN 1/2 0.695 / 0.690 V (over 0.36 V); MAS A/F
0.38 V (EC-184: about 0.4 V). The rest keep only a name lead or none (`ui/src/consultCids.ts`).
Switches and relays are not among the 54; on other Nissans they sit in `13xx`. This ECM lists
`13xx` and `14xx` in bitmaps of their own, `1300` and `1400`, outside the `1100`…`1220` chain
(`docs/DIARY.md`, 2026-12-04 evening): 15 CIDs `1302`–`1305`, `1307`–`1310`, `1313` (2 bytes) and 27
CIDs `1401`–`140D`, `1410`–`141D` (1 byte). C-10 reads them since 0.15.0 (§11.9).

**`13xx` and `14xx` (research of 2026-12-04, not checked on the FX35 yet).** RomRaider's Nissan
K-line logger reads `13xx` as two bytes: A = switch states, B = the bits the ECM supports, bit 0 the
LSB; it finds the switch CIDs through the same `13xx` bitmaps. On the FX35 the 15 CIDs support 52
bits. Bit names come from an older Nissan catalog printed by a scanner (row order, Cefiro A33 VQ20)
checked against later Nissan CAN definitions (OBDb 370Z, Murano, Maxima, Altima, Xterra), some with
the very same bytes as the FX35 (`1305` `68 44`, `1307` `00 42`, `130D` `10 3F`). Names are the
manual's Data Monitor items (EC-128…EC-131): `1302` CLSD THL POS b0, START SIGNAL b1, P/N POSI SW
b2, PW/ST SIGNAL b3, AIR COND SIG b4, LOAD SIGNAL b5; `1303` HO2S MNTR b4–b7; `1304` HEATER FAN SW
b4, IGNITION SW b7; `1305` BRAKE SW b2, IDL A/V LEARN b6; `1307` AIR COND RLY b6; `1308` FUEL PUMP
RLY b3; `1309` VENT CONT/V b1; `130A` THRTL RELAY b4; `130B` HO2S HTR b0–b3; `130C` readiness
(catalyst b0, EVAP b2, HO2S b5, HO2S HTR b6 — exactly the four SRT groups of EC-74); `130D` ASCD
MAIN/CANCEL/RESUME/SET b0–b3, BRAKE SW1 b4, BRAKE SW2 b5; `130E` ASCD and A/T overdrive b0–b5;
`130F` communication status (names uncertain); `1313` cooling fan b0 (high?) and b2 (low?). `1310`
and `1313` b1 unknown. Polarity of every bit is to be seen on the car.

**Seen on the FX35 (2026-12-05, engine off, ignition on, `docs/DIARY.md`): 1 = on.** `1304` b4 HEATER
FAN SW (fan switched on, stayed 1); `1305` b2 BRAKE SW (1 pressed); `130D` b4 BRAKE SW1 and b5 BRAKE
SW2 change together and opposite (released b4 = 1, pressed b5 = 1), with `1305` b2; `1302` b2 P/N POSI
SW (1 in P and N, 0 in R and D). `1302` b0 CLSD THL POS = 1 and `1304` b7 IGNITION SW = 1 fit the same
polarity. `1303` b6/b7 (HO2S1 MNTR) flicker on their own with the engine off. Headlights, rear
defogger and the cruise buttons changed nothing with the engine off. Older Nissan K-line scanners
(TECU) list `2214` as freeze-frame data, separate from the live `2211`/`2212`/`2213`: `14xx` is most
likely the freeze frame; its layout is unknown. `1421`–`1455` (unlisted) stay unread.

Checked on the FX35 with the engine running (2026-12-04 evening, `docs/DIARY.md`): `1201`, `1204`,
`1206`, `1207`, `1208`, `1123`, `1124`, `110A`, `1117`, `120F`, `120D`, `1135`, `1118`, `111A` with
the formulas above (`1118` HO2S1 (B1), A/100 V). `1138` read only zeros and stays a candidate.

Also from public captures (other Nissan ECUs; checksums checked): `3E` is answered with `7E`
on a Nissan Note ECM; a definition holds across repeated `21 81 04 01`; tools poll every
40–50 ms. In ISO 14230-3 the `04 01` tail of `21`/`22` is the transmission mode (`04` fast) and
the maximum number of responses (`01`).
