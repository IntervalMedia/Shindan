# Shindan — user guide

[Русский](guide.md) · [日本語](guide.ja.md) · [README](../README.en.md)

How to connect, what each tab does, how to read the results and what to do when something goes
wrong. "Normal" values always come from the 2003 FX35 factory service manual, with the page; anything
not from the manual says so.

## Contents

1. [Before you start](#1-before-you-start)
2. [Connecting, and when it does not connect](#2-connecting-and-when-it-does-not-connect)
3. [OBD-II tabs](#3-obd-ii-tabs)
4. [Consult II](#4-consult-ii)
5. [Research mode](#5-research-mode)
6. [Recordings, reports and files](#6-recordings-reports-and-files)
7. [Safety](#7-safety)

## 1. Before you start

- **Cable:** "VAG COM KKL 409.1" (USB to OBD-II), preferably with an FTDI FT232R chip. ELM327 adapters
  do not work.
- **Once, for FTDI:** Device Manager → Ports (COM & LPT) → your port → Properties → Port Settings →
  Advanced → **Latency Timer = 1 ms**. With the default 16 ms the ECU often does not answer.
- **OBD-II socket:** under the steering wheel, on the left. Cable fully in, ignition on.
- **Laptop in the car:** while driving a passenger holds it; the driver does not look at the screen.

## 2. Connecting, and when it does not connect

Choose the COM port and press **Connect**. The program finds the protocol by itself (ISO 9141-2 or
ISO 14230 KWP2000) and reads codes and readiness straight away. Without a car, press **Demo**.

| What you see | What to do |
|---|---|
| "The ECU does not answer" | Ignition on? Cable fully in? Latency Timer = 1 ms? Switch the ignition off for 10 s and try again. Under Advanced, try another protocol or "Byte 00 at 360 baud" instead of break. |
| The port is not listed | The cable was not recognised: another USB port, the FTDI driver. |
| The link drops while driving | The program restores it by itself for up to a minute; the recording goes on. If it happens often, check the socket and the cable. |
| An unclear error | Under Advanced turn on "Write an exchange log", repeat, and use "Pack files for a bug report" under Recordings (top bar). Send it in [Issues](https://github.com/ivan-zhuravlev/Shindan/issues). |

## 3. OBD-II tabs

### Codes
Stored and pending codes with titles (Nissan P1xxx codes from the manual, with the page), the Check
Engine lamp, and the freeze frame: the values at the moment a code was stored.

**Clearing** is a button with a confirmation. Before clearing, the program saves a report by itself.
The manual (EC-80) clears with the ignition on and the engine stopped. The freeze frame, monitor
readiness and test results go with the codes: the monitors have to run again.

### Car check
A quick engine check against the manual. In order:
1. **Codes and readiness:** "Read codes".
2. **Warm idle, 60 s.** Engine warm (above 70 °C), P or N, A/C and headlights off, car standing. Press
   Start and touch nothing.
3. **2,000 rpm, 30 s.** Hold 2,000 with the pedal (window 1,850–2,150).
4. **2,500 rpm, 15 s.** Hold 2,500 (window 2,350–2,650).

A phase counts only the time its conditions hold (warm, standing, engine speed in the window) and ends
by itself; when a condition is not met it says which. At the end: "Save report".

| Compared | Normal | Page |
|---|---|---|
| Idle speed | 650 ± 50 rpm | EC-98 |
| Mass air flow at idle / at 2,500 | 2.0–6.0 / 7.0–20.0 g/s | EC-139 |
| Load | 5–35 % | EC-139 |
| Timing at idle / at 2,000 | 13–18° / 25–45° | EC-139 |
| Front O2 sensors at 2,000 | more than 5 swings 0–0.3 ↔ 0.6–1.0 V in 10 s, never above 1.0 V | EC-138, EC-224 |
| Fuel trim (short + long term) | within ±10 % | rule of thumb |

"No data" for an O2 sensor means it was read fewer than three times a second and cannot be judged; it
is not "out of range".

### Readiness
Which self-tests (monitors) the ECU has finished since the codes were cleared. Next to it, the
factory driving pattern: the program marks from live data which parts are done.

### Tests (mode 06)
Results of the ECU's self-tests: catalysts, EVAP leaks, O2 sensors and their heaters. The latest
value, the limit and whether it is within.

### Live data and charts
Tick values on the left and press Start. The fewer values, the more often each is read. Air flow,
load, timing and coolant show the manual's reference under the tile. The bell on a tile is your own
alarm: a limit beyond which the tile blinks and the program beeps. Charts: the last 15 minutes, two
values per chart, a past recording can be laid over.

**Fuel use (estimate):** "Fuel use" (L/h), "Fuel per 100 km" (from 5 km/h) and "Trip average".
Computed from mass air flow: fuel = air / 14.7, petrol 0.745 kg/L. It reads high on overrun and low at
full throttle. Set the fill-up correction on the Analysis tab.

**Driving mode:** four big numbers on a dark screen, or a tachometer and speedometer; marks with F1–F4.

### Analysis
A look at what was read (and at recorded drives under Recordings):
- **Fuel trims** by operating window (idle, 2,500 standing, driving) with hints. Hints are hypotheses,
  not a diagnosis.
- **Idle:** median and spread against 650 ± 50.
- **Warm-up:** minutes to 70 °C.
- **Fuel use** and the **fill-up correction**: if receipts and the odometer show 8 % more than the
  program, set 1.08. It applies to live data too.
- **Acceleration** 0–60, 0–100, 60–100 km/h. A standing run starts at the last reading of 0 km/h; the
  accuracy is the longest gap between speed readings in the run. For a precise time choose only speed
  and engine speed in live data. Only where it is legal and safe.

### ECU learning
Under Learning in the top bar. The manual's procedures without CONSULT: accelerator released position, throttle closed position,
idle air volume (after cleaning the throttle, EC-63–64). The program leads you step by step, counts
the seconds and then checks the result in live data. Nothing is sent to the car: you do it all.

## 4. Consult II

**Switch to Consult II** after connecting. Nissan's own protocol: it shows more than OBD. Read only as
well. While Consult reads, OBD is off; after Stop it comes back by itself.

### Live data
Pick a unit by its card: **engine** (10, 1CG071), **transmission** (18, CL101), **AWD** (22, CG100).
The program wakes the unit and checks its number: live data starts only on units it has been checked
on. Ready sets make reading faster.

Marks: no mark — checked on the FX35 (against OBD, GPS or the manual); "candidate" — name and formula
from open sources, not checked; "?" on a switch — the bit has not been seen changing yet.

If a unit answers wrongly, the program reconnects by itself (up to 5 times a minute). If the engine
stalls while reading, the program keeps 30 seconds before and after and shows what changed before it
stopped.

### Transmission summary
Below the transmission live data, a summary of this run: time in each gear, shifts and the speeds
they happen at, each gear's ratio against the manual (AT-351), converter lock-up in 4th and 5th above
50 km/h, ATF temperature. Choose the **"transmission summary"** set (7 values, about once a second):
the full list is read too slowly to compare ratios.

A difference of more than 5 % from nominal is worth a look (a rule of thumb): slipping clutches show a
ratio above nominal.

### Drivetrain view
The car from above, from the AWD unit: wheel speeds (faster or slower than the others), coupling
current in amperes, throttle, brake, ABS/VDC signals. "Front : rear" is a **rough estimate**:
50 % × current / 2.0 A (torque proportional to current — TF-25; about 2.0 A in LOCK — TF-42; LOCK is
50 : 50 — TF-26). It ignores load; it shows when and how much the unit brings in the front, not a
measurement.

### Probe
Which values a unit supports — for any Nissan of these years, engine off. The report can go with an
issue: that is how new cars get added.

## 5. Research mode

Ticked on the Probe tab. What is still being checked:

- **Unworked bytes** of the units, shown as they are.
- **Unit fault codes (A3):** engine, transmission, AWD, ABS. Engine off, car standing. The engine
  first: the program compares its answer with the OBD codes.
- **Clearing transmission, AWD and ABS codes**, after reading them: "Clear this unit's codes…". The
  manual's conditions: transmission — ignition on, engine stopped (AT-50); ABS and AWD — after the
  repair drive a minute at 30 km/h, switch the ignition off, start again and clear with the engine
  running (BRC-40, TF-44). The program sends the request once and saves a report: codes before, the
  answer, codes after. The engine unit is cleared over OBD.
- **ABS/VDC, standing only.** While the program reads it, ABS, TCS and VDC may not work and the ABS,
  SLIP and VDC OFF lamps may light. Reading starts only at 0 km/h and stops by itself if a wheel moves.
  Afterwards switch the ignition off and on before driving.

## 6. Recordings, reports and files

Everything is in `Documents\Shindan`:

| Folder | What is in it |
|---|---|
| `Recordings` | OBD live data recordings (`.shrec`) with marks. Deleted ones go to `Recordings\Deleted`. |
| `Consult II` | Consult live data CSV, probe reports, code reads (`… codes.txt`) and clears (`… clear.txt`), stall events. |
| `Reports` | HTML reports: codes, freeze frame, readiness, tests, values with references, analysis, car check. Open, print or save as PDF. |
| `Tests` | Mode 06 results. |
| `Exports` | Recordings exported to CSV. |
| `Exchange logs` | Exchange logs (when turned on). |
| `Bug reports` | Packs for a bug report. |

**Recordings** (top bar): search, view with charts and analysis, trim, export to CSV, delete (to
`Deleted`, not for good).

## 7. Safety

- In normal mode the program only reads. Codes are cleared only on your command, after a confirmation.
- Never sent: security access (`27`), actuator commands, writing and flashing. The full list of what
  the program may send is in [protocol.md](protocol.md#5-what-may-be-sent-allow-list).
- If a lamp lights on the cluster while Consult reads, stop reading; the ABS/SLIP/VDC OFF lamps after an
  ABS read go out after switching the ignition off and on.
- The program never goes online. More in [SECURITY.md](../SECURITY.md).
