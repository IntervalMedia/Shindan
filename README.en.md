# Shindan

[Русский](README.md) · **English** · [日本語](README.ja.md)

<img src="assets/emblem.png" alt="" width="160" align="right">

A diagnostic program for **Nissan and Infiniti 2002–2008** through the OBD-II socket and a cheap
K-line USB cable. Reference car: **Infiniti FX35 S50 2003 (VQ35DE)**. It reads fault codes with
their titles and the freeze frame, monitor readiness (EVAP included), shows live data with charts
and records drives.

The program **only reads**: it does not clear codes, switch anything on or change anything in the car.

> Version 0.1 is the first one. It covers standard OBD-II and is tested against the simulator; it
> has not been tried on a car yet. Nissan Consult II data (more values, reference values from the
> service manual) and the ABS unit come in later versions.

![Codes](docs/images/codes-en.png)

## What you need

- A computer with **Windows 10 or 11**.
- A **K-line cable "VAG COM KKL 409.1"** (USB, OBD-II plug), preferably with an **FTDI FT232R** chip.
  ELM327 adapters do not work: they cannot do the wake-up this program does.

You can try the program without a car or cable: the **Demo** button starts the simulator (its data
is made up).

## Cars

| Car | What works |
|---|---|
| **Infiniti FX35 S50 2003 (VQ35DE)** — reference | Standard OBD-II: codes, freeze frame, readiness, live data. Testing on the car is the next step |
| Other Nissan / Infiniti 2002–2008 with K-line | The same should work: the protocols are standard (ISO 14230-4, ISO 9141-2). Tried it? Open an [issue](https://github.com/ivan-zhuravlev/Shindan/issues) with an exchange log |
| 2009+ cars (CAN) | Not supported |

## Download and run

1. Open **[Releases](https://github.com/ivan-zhuravlev/Shindan/releases)** — the newest version is at the top.
2. Under **Assets**, download `Shindan.<version>.exe`. It is a single file; nothing to install.
3. Run it. Windows may warn that the file is not signed: **More info → Run anyway**. You can check
   the checksum first — see [SECURITY.md](SECURITY.md).

## First connection

1. FTDI cable: Device Manager → port → Port Settings → Advanced → **Latency Timer = 1 ms** (once).
   With the default 16 ms the link may fail.
2. Plug the cable into the OBD-II socket (under the steering wheel, left) and the laptop's USB;
   switch the ignition on.
3. Choose the COM port (an FTDI cable is marked) and press **Connect**. The program finds the
   protocol itself and shows it, the ECU address, the VIN and calibration ID if the ECU reports them.
4. Codes and readiness are read right away; **Live data → Start** shows values and records.

## What it does

| | |
|---|---|
| **Codes** | Confirmed (mode 03) and pending (mode 07), with SAE titles in three languages; Check Engine lamp; freeze frame — values when the code was stored |
| **Readiness** | Which self-tests the ECU has finished since the codes were cleared: misfire, fuel system, catalyst, EVAP, O2 sensors and more |
| **Live data** | Everything the ECU supports: engine speed, coolant temperature, fuel trims per bank, mass air flow, O2 sensors, timing, load, throttle…; tiles and charts |
| **Recordings** | Each drive is saved by itself (raw ECU answers); marks along the way; zoomable charts |
| **Exchange log** | Every byte with a timestamp — for link problems |
| **Languages** | Русский, English, 日本語 |

![Live data](docs/images/live-en.png)

## Where the files are

`Documents\Shindan\`:
- `Recordings\` — recordings (`2026-12-01 12-00-00.shrec`);
- `Exchange logs\` — exchange logs, if turned on under Advanced;
- `Program log.txt` — the program log: connections, errors, recordings, crashes, with times;
- `For the developer\` — archives made with Recordings → Pack files for the developer.

## Safety

- The program contains only read requests: the list and the automated test that checks every byte
  are in the [protocol notes](docs/protocol.md#5-what-may-be-sent-allow-list).
- It never goes online and sends nothing about you or the car anywhere. To hear about new versions,
  use Watch → Custom → Releases on GitHub.
- Download only from [Releases](https://github.com/ivan-zhuravlev/Shindan/releases); how to check
  the file is in [SECURITY.md](SECURITY.md).
- Connect while parked; on the move, let a passenger watch the laptop.

## If something does not work

| What you see | What to do |
|---|---|
| No COM ports | Replug the cable, press Refresh. If that does not help — install the FTDI VCP driver |
| The cable is marked "counterfeit chip disabled by the driver" | This cable will not work: use another cable or an older FTDI driver |
| "The ECU does not answer" | Ignition on? Cable fully in? Check the Latency Timer. Under Advanced, try another protocol or "Byte 00 at 360 baud" |
| Any other link error or a crash | Turn on the exchange log under Advanced and try again. Then Recordings → Pack files for the developer, and attach the zip to an [issue](https://github.com/ivan-zhuravlev/Shindan/issues) |

## Where the data comes from

Protocols and formulas follow ISO 14230, ISO 9141-2, SAE J1979 and J2012; every rule with its
source is in the [protocol notes](docs/protocol.md). Reference values will come only from the FX35
service manual, with page numbers. Also: [recording format](docs/recording-format.md),
[changelog](CHANGELOG.md), [for developers](docs/DEVELOPMENT.md).

## License

MIT © 2026 Ivan Zhuravlev
