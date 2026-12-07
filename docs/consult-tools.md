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
