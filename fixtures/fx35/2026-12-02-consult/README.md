# Infiniti FX35 S50 2003, VQ35DE — clearing codes and the Consult II probe, 2026-12-02

Shindan 0.3.0, K-K-L cable "VAG COM KKL 409.1" (FTDI, latency timer 1 ms) on COM4, Windows 11.

| File | What |
|---|---|
| `program-log.txt` | The whole session: connection, codes, clearing codes (`04` → cleared), two live data runs, three probes |
| `idle-10-pids.shrec` | Live data, 10 PIDs, engine at idle warming up (coolant 39–50 °C) |
| `18-pids.shrec` | Live data, 18 PIDs, idle with a few revs |
| `probe-idle-cold.txt` | Consult II probe, idle at 1025 rpm, coolant 51 °C |
| `probe-moving.txt` | The same at 900 rpm, 6 km/h |
| `probe-idle-warm.txt` | The same at 650 rpm, coolant 79 °C |

What it showed (`docs/protocol.md` §11.4):

- Live data: one request every 195 ms (median), against about 300 ms before K-12 and the 1 ms
  latency timer.
- Mode 04 answered `44`; codes read right after: none.
- Consult II: the ECM answers the physical fast init from tester `FC`, key bytes `5D 8F`.
  `1A 81` → `5A` + "1CG071" (the same as the OBD calibration ID). `1A 80` → `5A 00 00`.
  `1A 82` → `5A` + "1CG07110" + six `FF` + `00 00`. `1A 83` → `7F 1A 94`; `1A 84`…`1A 9F` →
  `7F 1A 10`. Every `21 00`…`21 FF` → `7F 21 12`. `82` → `C2`. The three runs are identical.
- After each probe the OBD session came back by itself.
