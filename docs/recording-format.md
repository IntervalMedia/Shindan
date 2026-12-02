# Recording format

Recordings are saved in `Documents\Shindan\Recordings\` as `YYYY-MM-DD HH-MM-SS.shrec`: UTF-8 text,
one JSON object per line. Each line is flushed as soon as it is written, so a recording cut off by
a crash or a flat laptop battery keeps everything up to that moment.

The values are stored **raw** (the data bytes of each answer), not converted: if a conversion is
corrected later, old recordings show the corrected values too.

## Lines

The first line is the header:

```json
{"type":"header","format":"shindan-recording-1","app":"0.1.0","startedAt":"2026-12-01T12:00:00+07:00",
 "source":"COM3","simulated":false,"protocol":"iso14230-fast","ecu":16,"vin":null,"o2Layout":"two",
 "pids":[5,12,20]}
```

| Field | Meaning |
|---|---|
| `source` | COM port, or `simulator` |
| `protocol` | `iso14230-fast`, `iso14230-slow` or `iso9141` |
| `ecu` | address of the ECU whose answers are recorded (decimal) |
| `o2Layout` | `two` (PID 13) or `four` (PID 1D): how O2 sensors are named |
| `pids` | the PIDs polled, in order |

Then, in time order (`t` is milliseconds since the start):

| Line | Meaning |
|---|---|
| `{"type":"pid","t":120,"pid":12,"data":"0AC8"}` | Mode 01 answer: data bytes after `41 pid`, hex |
| `{"type":"codes","t":5000,"stored":["P0455"],"pending":[]}` | Codes read during the recording |
| `{"type":"mark","t":7000,"text":"2500 rpm"}` | A mark typed by the user |
| `{"type":"event","t":9000,"kind":"link-lost"}` | Something the program noticed: `link-lost`, `link-restored` (protocol.md, K-13) |
| `{"type":"end","t":60000}` | Normal end; missing if the recording was cut off |

Unreadable lines are skipped and counted when the recording is opened.

A trimmed recording (Recordings → Trim) is the same format: the header keeps everything but
`startedAt`, which moves to the start of the part kept; all times count from there. The full
original is moved to `Recordings\Deleted\` first.
