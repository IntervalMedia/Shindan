# Consult II tools and the fuel estimate

Approved by the owner on 2026-12-04. Since 0.17.0. Nothing new is sent to the car: everything below
works on values the program already reads (Consult II C-10, OBD mode 01).

## Sets of Consult parameters

The fewer CIDs are read, the more often each one updates (the FX35 ECM answers about 7 requests a
second). Ready sets in the parameter list, each only from the CIDs the ECM lists itself:

| Set | CIDs | What for |
|---|---|---|
| Main | the default 17 | general view |
| Idle | `1201 1101 1209 1204 1206 1207 1208 110A 1117 1123 1124` | warm idle against EC-138/139 |
| Pedal and throttle | `120D 120E 120F 1210 1302 130A 1201` | both tracks of both sensors, closed-pedal bit, throttle relay |
| O2 bank 1 | `1118 111A 1123 1303 1201 1101` | upstream and downstream voltage, alpha, rich/lean bits |
| Valve timing | `1135 1138 1201 1117` | phase against solenoid duty |
| Load and fan | `1201 1101 1302 1307 1313 1223 1103` | A/C, electrical loads, cooling fan, supply voltage |
| Stall | `1201 1209 1103 1308 130A 120D` | the stall watch below |
| 13xx | `1302`–`1305`, `1307`–`1310`, `1313` | switches and states, as bits; "?" = bit not yet seen to change on the FX35 |
| 14xx | `1401`–`140D`, `1410`–`141D` | probably the freeze frame, as bytes |
| 15xx | `1502`–`150A` | laid out like 13xx, meaning unknown (since 0.21.0) |

In research mode (since 0.22.0) the same view reads the transmission or AWD ECU instead (C-14,
`docs/protocol.md` §11.14), since 0.25.0 also while driving (C-15, §11.16), only the CIDs each unit
lists. Unnamed values are bytes and bits, with the decimal under each byte value.

Since 0.31.0 the named values of the transmission and AWD ECUs are there without research mode;
the unnamed bytes stay in research mode. A separate tab, "Drivetrain view", draws the car from above from the AWD
ECU's live data: the four wheel speeds (a wheel 5 % faster or slower than the average of the four is
marked), the coupling current as a bar on the shaft to the front, throttle, brake and the ABS/VDC
signal (`1202`–`1205`, `1110`, `1109`, `1301`, `1305`).

Marks (since 0.25.0): a value checked on the FX35 has none; "candidate" and "bytes" mark the rest,
and "?" a switch bit not yet seen to change.

## Stall watch

While Consult live data runs, the program keeps the last 30 s of values. When engine speed (`1201`)
falls from over 400 rpm to 0 — or the ECM stops answering while the engine ran — it marks the moment,
keeps collecting for 30 s more (or until live data ends) and saves the 60 s as
`Consult II\<time> stall.csv` (`t_ms;cid;data;value`, `t_ms` relative to the stall). On screen: a
table of each parameter's value at −10, −5, −2, −1 s, the stall and +2 s.

It shows an order of observations, not a cause: at 2–3 updates per parameter a second a short event
can fall between two reads, and relay bits are ECM commands, not measured currents.

## Fuel estimate (OBD analysis)

From mass air flow (OBD `10`), only where the ECU reports closed loop (PID `03` = 2) on a warm engine:
fuel = air / 14.7 (stoichiometric petrol), at 0.745 kg/L. Shown with the word "estimate" and the
assumptions: idle in L/h (median), driving in L/100 km (fuel / distance over moving closed-loop
samples, at least 1 km), the litres and kilometres counted, and the share of the recording they
cover. Open loop (warm-up, full load, fuel cut) is left out, so the total is a lower bound.

**Live (since 0.34.0).** The same formula on every MAF reading, in all conditions: `fuel_lph` (L/h),
`fuel_l100` (from 5 km/h) and `fuel_trip` (litres over kilometres since live data started, from
0.5 km). Virtual values: never polled; choosing one polls MAF and speed. On overrun the ECU cuts fuel
while air still flows, so the live figure reads high there and low at full throttle. A correction
factor (0.5–1.5, default 1.00, kept in the program) set from fill-ups scales every fuel figure.

## Car check (OBD, since 0.34.0)

Codes (`03`, `07`, `01`) and three phases on live data, each with its own small set of values so the
ones that matter are read often: warm idle 60 s (rpm 400–1000, standing, coolant > 70 °C), 2,000 rpm
30 s (window 1,850–2,150; rpm, timing, front O2 sensors), 2,500 rpm 15 s (2,350–2,650; rpm, MAF,
load). Only time inside the conditions counts; a phase ends by itself. References: idle 650 ± 50 rpm
(EC-98), MAF, load and timing (EC-139), O2 sensors at 2,000 rpm switching between 0–0.3 V and
0.6–1.0 V more than 5 times in 10 s and never above 1.0 V (EC-138, EC-224); trims ±10 % is a rule
of thumb. An O2 result with fewer than 3 readings a second is "no data", not "out of range".

## Acceleration times (OBD analysis, since 0.34.0)

From vehicle speed (OBD `0D`): 0–60 and 0–100 from the last reading at 0 km/h, 60–100 from the
crossing of 60; crossings interpolated between readings. A run ends when the speed drops 3 km/h
below its peak or readings stop for 2 s. Each time carries the longest gap between readings in the
run as its accuracy.

## Transmission summary (Consult II TCM, since 0.34.0)

Built from the run's own readings: time per gear from `130B`; shifts on each change of `130B` with
`1101`; ratio `111C` in a gear held for 2 s above 10 km/h, kept only if the next `130B` reading still
shows that gear, against AT-351 (3rd 1.472 from the April 2003 specification sheet, since AT-351's
1.417 disagrees with the 1.48 measured); lock-up in 4th/5th above 50 km/h from `1107` − `1104`
(locked within ±64 rpm), `1110` and `110B` as candidates. Values are paired only when both are at most
2 s old, so the full 47-CID list (5.7 s a cycle) gives shifts and times but no ratios; the set
"transmission summary" reads 7 values about once a second.
