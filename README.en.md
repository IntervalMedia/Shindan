# Shindan

[Русский](README.md) · **English** · [日本語](README.ja.md)

<img src="assets/emblem.png" alt="" width="160" align="right">

A free diagnostic program for **Nissan and Infiniti 2002–2008** through the OBD-II socket and a cheap
K-line USB cable. It reads fault codes and the freeze frame, monitor readiness, shows live data with
charts and records drives, and over Nissan Consult II it reads what OBD-II does not have: engine,
transmission and AWD ECU data. Reference car: **Infiniti FX35 S50 2003 (VQ35DE)**.

The program **reads** and never switches anything on in the car. The one thing it can change is
clearing the codes, only when you tell it to and after a confirmation.

![Codes](docs/images/codes-en.png)

## What you need

- A computer with **Windows 10 or 11**, or macOS (the macOS build has not yet been tested with a car).
- A **K-line cable "VAG COM KKL 409.1"** (USB to OBD-II), preferably with an **FTDI FT232R** chip.
  ELM327 adapters will not work.

You can try the program without a car: the **Demo** button starts the simulator.

On the macOS branch, CI builds an unsigned app bundle as a workflow artifact. See
[Development](docs/DEVELOPMENT.md) for a local build. macOS may block an unsigned, unnotarized
app. A USB K-line cable is still required: ELM327 and CAN are not supported. Cable drivers,
serial-port access and wake-up timing on macOS need hardware validation before relying on them.

**Cars.** The 2003 FX35 is tested (ISO 9141-2). Other Nissan and Infiniti 2002–2008 with K-line
should work the same way, since the protocols are standard; if you try one, please open an
[issue](https://github.com/ivan-zhuravlev/Shindan/issues). 2009+ cars (CAN) are not supported.

## Getting started

1. Download `Shindan.<version>.exe` from
   **[Releases](https://github.com/ivan-zhuravlev/Shindan/releases)** (under Assets). Nothing to
   install. Windows will warn that the file is not signed: **More info → Run anyway**. How to check
   the file: [SECURITY.md](SECURITY.md).
2. Once, for an FTDI cable: Device Manager → port → Port Settings → Advanced → **Latency Timer =
   1 ms**. With the default 16 ms the link may fail.
3. Cable into the OBD-II socket under the steering wheel and into USB, ignition on.
4. Choose the port and press **Connect**. The program finds the protocol itself and reads codes and
   readiness right away. For live data: **Live data → Start**.

How to connect, what each tab does and how to read the results: the
[user guide](docs/guide.en.md).

## What it does

- **Codes:** confirmed and pending, with SAE titles in three languages (Nissan P1xxx codes from the
  2003 FX35 manual, with the page); Check Engine lamp; freeze
  frame. Clearing, with a confirmation that says what goes along with the codes.
- **Monitor readiness:** which self-tests the ECU has finished since codes were cleared (catalyst,
  EVAP, O2 sensors and more). Next to it, the manual's driving pattern: the program marks from live
  data which parts of it are done.
- **Car check:** codes and readiness, then warm idle, 2,000 and 2,500 rpm. Each value is compared
  with the manual (with the page): "normal", "out of range" or "no data", and a report at the end.
  Handy before buying a used car, too.
- **Analysis:** fuel trims by operating window (idle, 2500 rpm, driving) with hypothesis hints, idle
  stability against the manual, warm-up, a fuel use estimate with a fill-up correction, 0–60, 0–100
  and 60–100 km/h times. Works for recorded drives too.
- **Report:** one HTML page with everything read (codes with titles, freeze frame, readiness, tests,
  values with references, analysis) — open, print or save as PDF. Before clearing codes the program
  saves one by itself. Recordings export to CSV.
- **Tests (mode 06):** results of the ECU's self-tests — catalysts, EVAP leaks, O2 sensors and their
  heaters: the latest value, the limit and whether it is within.
- **Live data:** everything the ECU supports — engine speed, temperatures, fuel trims per bank, mass
  air flow, O2 sensors, timing, load, throttle. Charts of the last 15 minutes, two per chart, over a
  past recording for comparison. Air flow, load, timing and coolant show the FX35 manual's
  reference with its page. Fuel use (estimated from mass air flow): instant, per 100 km and the trip
  average, in driving mode too.
- **Your own alarms:** a limit for any value; the tile blinks and the program beeps.
- **Driving mode:** four big numbers on a dark screen, or a tachometer and speedometer like the
  cluster's; marks with F1–F4.
- **ECU learning:** accelerator pedal released position, throttle valve closed position and idle air
  volume, by the manual's procedures without CONSULT. The program guides step by step, counts the
  seconds and checks the result through live data; it sends nothing to the car.
- **Recordings:** each drive is saved by itself, with marks; search, trim, delete (to a `Deleted`
  folder, not for good). If the link drops, the program restores it by itself for up to a minute
  and the recording goes on.
- **Русский, English, 日本語.**

![Car check](docs/images/check-en.png)

![Live data](docs/images/live-en.png)

![Driving mode](docs/images/drive-en.png)

### Nissan Consult II

A separate mode: "Switch to Consult II" after connecting. Read only as well.

- **ECU cards:** engine, transmission, AWD. Pick one; the program wakes it and checks it is the
  right unit.
- **Engine ECU live data:** all 105 values the ECU lists itself: injection and mixture ratios per
  bank, sensor voltages, timing, pedal and throttle, VVT, relays, switches (brake, P/N, A/C, fans),
  freeze frame and more.
- **Transmission live data:** speeds, turbine and output shaft speed, gear ratio, gear, selector
  position, brake, manual mode.
- **Transmission summary** below the live data: time in each gear, shifts and the speeds they happen
  at, each gear's ratio against the manual, converter lock-up in 4th and 5th, ATF temperature.
- **AWD live data:** all four wheel speeds, coupling current, throttle, brake, ABS/VDC signals.
- **Drivetrain view tab:** the car from above: which wheel is faster or slower, how much current
  the coupling gets, whether torque goes to the front. You can see how the drive works when
  accelerating and when a wheel spins.
- Every value has a readable name in Russian, English and Japanese. Ready sets: idle, pedal, O2
  sensors, VVT, load, transmission temperatures and speeds, selector. What has been checked on an
  FX35 against OBD, GPS and the manual has no mark; the rest is marked "candidate".
- Reading works standing or driving; after a short link glitch the program reconnects by itself.
- **Stalls:** if the engine stalls while reading, the program keeps 30 seconds before and after and
  shows what changed before it stopped.
- **Discovery:** which values the ECU supports, for any Nissan of these years, engine off.
- **Research mode** (switched on by hand): bytes not yet worked out, reading engine, transmission,
  AWD and ABS fault codes over Consult, clearing transmission, AWD and ABS codes (with a confirmation
  and the manual's conditions), ABS/VDC live data with the car standing only.
- Consult live data starts on the units it has been checked on (FX35 2003: engine 1CG071,
  transmission CL101, AWD CG100). On other cars discovery works; its report can go with an
  [issue](https://github.com/ivan-zhuravlev/Shindan/issues).

![Consult II live data](docs/images/consult-en.png)

![Drivetrain view](docs/images/awd-en.png)

![Transmission summary](docs/images/tcm-en.png)

![ABS/VDC standing (research mode)](docs/images/abs-en.png)

## If something does not work

| What you see | What to do |
|---|---|
| No ports | Replug the cable, press Refresh. If that does not help, install the FTDI VCP driver |
| "Counterfeit chip disabled by the driver" | This cable will not work: use another cable or an older FTDI driver |
| "The ECU does not answer" | Ignition on? Cable fully in? Latency Timer = 1 ms? Under Advanced, try another protocol or "Byte 00 at 360 baud" |
| Another error or a crash | Turn on the exchange log under Advanced and try again. Then Recordings → Pack files for a bug report, and attach the zip to an [issue](https://github.com/ivan-zhuravlev/Shindan/issues). Check the zip first: the recordings hold the VIN |

## Safety and data

- Read requests go to the car and, on your command, clearing the codes; an automated test checks every byte
  ([list of requests](docs/protocol.md#5-what-may-be-sent-allow-list)).
- The program never goes online. Recordings and logs stay on your computer, in `Documents\Shindan\`.
- Connect while parked; on the move, let a passenger watch the laptop.

Formulas and protocols follow ISO 14230, ISO 9141-2, SAE J1979 and J2012, with a source for every
rule ([protocol notes](docs/protocol.md)). Reference values come only from the service manual, with
the page number. Also: [changelog](CHANGELOG.md), [recording format](docs/recording-format.md),
[for developers](docs/DEVELOPMENT.md).

## License

MIT © 2026 Ivan Zhuravlev
