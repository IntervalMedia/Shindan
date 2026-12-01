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
- **[FX35]** Our own sessions on an Infiniti FX35 S50 2003, VQ35DE — **none yet**; results will go to
  `fixtures/fx35/` and into this file.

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

Sources: [14230-2], [14230-4], [9141-2]. Which one the 2003 FX35 engine ECU answers is
**unconfirmed**: "Automatic" tries them in the order above; the answer goes into [FX35].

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
| K-5 | Wait for an answer up to 100 ms (P2), for the rest of a message up to 60 ms between bytes, and keep at least 60 ms (P3) before each request. | The standard P2max is 50 ms and P1max 20 ms; the USB chip adds up to its latency timer (16 ms by default). |
| K-6 | 5-baud init: address `33`, sync `55` within 400 ms, key bytes, then after 30 ms (W4) the inverted key byte 2; the ECU must answer `CC` (inverted address). | [9141-2], [14230-2]. |
| K-7 | ISO 14230: a message ends when the length from its header is reached. ISO 9141-2: a message ends after 10 ms of silence once its checksum matches, or after 60 ms regardless; more than 11 bytes is an error. | ISO 9141-2 has no length byte; messages are separated by P2 ≥ 25 ms. |
| K-8 | After a request, every answer arriving within P2 of the previous one is collected (several ECUs may answer one functional request). `7F sid 78` ("response pending") extends the wait to 5 s. | [14230-2]. |
| K-9 | No message closes the session: it ends by itself after 5 s without requests (P3max). While connected and idle, the app sends `01 00` every 2 s. | P3max = 5 s [14230-4]; StopCommunication is not needed and stays off the allow-list. |
| K-10 | When no wake-up works, the error lists what each attempt heard: nothing at all (cable or wiring), only the cable's echo (the ECU did not wake up), or which bytes came back (wrong protocol or timing). | Silence and a wrong answer need different fixes. |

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
| `07` | Pending fault codes | [J1979] |
| `09 00`–`09 06` | Vehicle information (VIN, calibration ID) | [J1979] |

Not sent, on purpose: `04` (clear codes, turns the lamp off and resets readiness), `08` (on-board
test control, e.g. the EVAP leak test), `05`/`06` (not used yet), and every KWP2000 or Nissan
service (`10`, `14`, `21`–`3D`, …). Consult II reading (`21`/`22` with Nissan identifiers) is
stage 3 and will be added only after its own specification here.

| ID | Rule |
|---|---|
| O-1 | `Client::send` takes a `Request`; before sending it checks the bytes against the allow-list again. |
| O-2 | A garbled exchange (checksum, framing, timeout, echo) is repeated once. Only read requests exist, so a repeat is always safe. |
| O-3 | Supported PIDs: `01 00`, then `01 20`, `01 40`… while the last bit of the previous bitmap is set. |
| O-4 | O2 sensor names follow PID 13 (2 banks × 4 sensors) or PID 1D (4 banks × 2). |
| O-5 | Mode 09 on the K-line: each answer is `49 info n` + 4 bytes; messages are joined by `n`, zero padding dropped. Mode 09 was optional before model year 2005 [J1979]: no answer is not an error. |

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

Which of these the 2003 FX35 engine ECU supports is **unconfirmed**: the program asks the ECU
(`01 00`, …) and shows only what it reports.

## 7. Fault codes

Two bytes per code ([J1979], [J2012]): bits 15–14 the letter (P, C, B, U), then four hex digits;
`00 00` is padding. Mode 03/07 answers on the K-line carry up to three codes per message.
Generic codes (P0, P2, P34–P39) have the SAE J2012 titles in `ui/src/dtcTitles.ts`; manufacturer
codes (P1, P30–P33) are shown without a title until checked against the service manual.

## 8. Reference values

None yet. Reference values will come only from the FX35 service manual of the right year
(section EC, "CONSULT-II Reference Value in Data Monitor" and "Specification Value"; AT; BRC),
each with its page number.

## 9. Open questions

| Question | How to check |
|---|---|
| Which protocol the 2003 FX35 engine ECU uses for OBD-II | Connect with "Automatic" and the exchange log on; the protocol is shown after connecting. |
| Does the break signal make a correct 25 ms pulse through the FTDI cable? | If the fast init fails, try "Byte 00 at 360 baud"; if both fail, record an exchange log. An oscilloscope on pin 7 settles it. |
| ECU addresses (engine `10`?) and whether the A/T ECU answers OBD requests | Shown after connecting ("ECUs answering"). |
| Does the ECU answer mode 09 (VIN)? | Shown after connecting. |
| Consult II: ECU address, service set, identifier table | Stage 3, read-only, after its own specification in this file. |
| Consult I on pins 12/13 for the other ECUs | Stage 4: needs another cable; pinout from the GI section of the manual. |
