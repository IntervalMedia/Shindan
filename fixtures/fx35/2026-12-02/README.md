# Infiniti FX35 S50 2003, VQ35DE — first connection, 2026-12-02

Shindan 0.1.0 (pre-release build), K-K-L cable "VAG COM KKL 409.1" (FTDI) on COM4, Windows 11.
Engine running at idle, warming up (coolant 66–67 °C), parked.

| File | What |
|---|---|
| `exchange-fast-init-only.txt` | Protocol "ISO 14230 fast init" forced: only the cable's echo came back |
| `exchange-break.txt` | "Automatic", break wake-up: fast init unanswered, 5-baud init answered (ISO 9141-2, key bytes `08 08`), then PIDs, mode 09, codes, readiness, freeze frame, keep-alive |
| `exchange-zero-byte.txt` | The same with the "byte 00 at 360 baud" wake-up |
| `exchange-live.txt` | Connection and 18 PIDs of live data for about a minute |
| `idle.shrec` | The live data recording of that session |
| `program-log.txt` | Program log of all attempts that morning |
| `idle-latency-1ms.shrec` | Later the same day, with the codes and framing fixes and the cable's latency timer at 1 ms: 18 PIDs, no errors, about 300 ms per request (100 ms of it was the wait for a second ECU, removed after) |

What it showed (details in `docs/protocol.md`, section [FX35]):

- Engine ECU answers ISO 9141-2 only, address `10`, key bytes `08 08`; the fast init gets no answer.
- Sync byte about 220 ms after the 5-baud address; answer bytes arrive 16 ms apart, one or two at a
  time — the cable's USB latency timer was still at its default 16 ms.
- Supported PIDs: `01 03 04 05 06 07 08 09 0C 0D 0E 0F 10 11 13 14 15 18 19 1C 21`.
- Mode 09: items 03–06 (no VIN); two calibration IDs, `1CG071` and `RX1001`.
- Mode 03 and 07: no codes. PID 01: `02 06 64 20` (see the open question in `docs/protocol.md` §9).
- About 3 requests per second.

Bugs found here and fixed after: an ISO 9141-2 answer ended too early when its first bytes added up
to the next byte (always for PID 04: "bad message: 2 bytes"); a repeated request could start while
the ECU was still sending a long answer ("cable echo" errors); two calibration IDs were shown run
together.
