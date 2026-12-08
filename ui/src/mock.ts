// A fake backend for `npm run dev` in a browser: layout work and screenshots only. It never talks
// to a car; the numbers are made up, like the desktop app's simulator.

import type { Backend, CodesInfo, ConnectInfo, LoadedRecording, ParamInfo, Progress, Sample } from "./api";

const PARAMS: ParamInfo[] = [
  ["fuel_sys1", 0x03, ""],
  ["fuel_sys2", 0x03, ""],
  ["load", 0x04, "%"],
  ["ect", 0x05, "°C"],
  ["stft1", 0x06, "%"],
  ["ltft1", 0x07, "%"],
  ["stft2", 0x08, "%"],
  ["ltft2", 0x09, "%"],
  ["rpm", 0x0c, "rpm"],
  ["speed", 0x0d, "km/h"],
  ["timing", 0x0e, "°"],
  ["iat", 0x0f, "°C"],
  ["maf", 0x10, "g/s"],
  ["tps", 0x11, "%"],
  ["o2_b1s1", 0x14, "V"],
  ["o2_b1s2", 0x15, "V"],
  ["o2_b2s1", 0x18, "V"],
  ["o2_b2s2", 0x19, "V"],
  ["runtime", 0x1f, "s"],
  ["mil_distance", 0x21, "km"],
].map(([id, pid, unit]) => ({ id: id as string, pid: pid as number, unit: unit as string }));

/// The demo car drives. A run that polls the fuel system status stands at warm idle (the car
/// check's first phase); one that polls no speed but the O2 sensors is held at 2,000 rpm, one that
/// polls only rpm, MAF and load at 2,500 (its other phases).
function value(id: string, t: number, held: number | null = null): number {
  const s = t / 1000;
  const wave = (p: number) => Math.sin((s * Math.PI * 2) / p);
  const o2 = (ph: number) => (Math.sin(s * (held === 2000 ? 4.4 : 1.3) + ph) > 0 ? 0.78 : 0.12);
  // Engine speed follows road speed through the gears (RE5R05A ratios, final drive 3.692, about
  // 28 rpm per km/h in a 1:1 gear); standing, it idles.
  const v = held === 0 || (held !== null && held > 0) ? 0 : Math.max(0, 55 + 45 * wave(23));
  const ratio = v < 18 ? 3.54 : v < 35 ? 2.264 : v < 55 ? 1.472 : v < 75 ? 1.0 : 0.834;
  const rpm = held !== null && held > 0 ? held : v > 0 ? Math.max(750, 28 * v * ratio) : 690 + 12 * wave(3.1);
  const load = held === 2500 ? 21 + wave(2.3) : v > 0 ? 22 + rpm / 160 + 2 * wave(2.3) : 18 + 0.8 * wave(2.3);
  switch (id) {
    case "fuel_sys1": return 2;
    case "fuel_sys2": return 0;
    case "load": return load;
    case "ect": return Math.min(84, 70 + s / 4);
    case "stft1": return 3 * wave(1.7);
    case "ltft1": return 2.3;
    case "stft2": return 4 * wave(1.9);
    case "ltft2": return 10.9;
    case "rpm": return rpm;
    case "speed": return v;
    case "timing": return held === 2000 ? 34 + 2 * wave(2.9) : v > 0 ? 15 + (rpm - 700) / 100 + wave(2.9) : 15 + 1.5 * wave(2.9);
    case "iat": return 31;
    case "maf": return held === 2500 ? 12.5 + 0.4 * wave(2.3) : 3.2 * (rpm / 690) * (load / 18) + 0.15 * wave(2.3);
    case "tps": return v > 0 ? 8 + v * 0.12 : 0;
    case "o2_b1s1": return o2(0);
    case "o2_b1s2": return 0.62;
    case "o2_b2s1": return o2(1.3);
    case "o2_b2s2": return 0.64;
    case "runtime": return Math.round(s);
    default: return 0;
  }
}

const info: ConnectInfo = {
  source: "simulator",
  simulated: true,
  protocol: "iso14230-fast",
  keyBytes: "E9 8F",
  echo: true,
  ecu: 0x10,
  ecus: [{ address: 0x10, pids: [...new Set(PARAMS.map((p) => p.pid))] }],
  o2Layout: "two",
  params: PARAMS,
  vin: "JNRAS08U00X000000",
  calids: ["SIMULATOR-0001"],
  cvns: [],
  cvnAdvertised: true,
  obdStandard: 0x01,
  o2Sensors: ["B1S1", "B1S2", "B2S1", "B2S2"],
  traceFile: null,
};

const codes: CodesInfo = {
  readAt: "12:00:00",
  ecus: [
    {
      address: 0x10,
      stored: ["P0455", "P0174"],
      pending: ["P0456"],
      storedAnswered: true,
      pendingAnswered: true,
      readiness: {
        mil: true,
        dtcCount: 2,
        compressionIgnition: false,
        monitors: [
          { id: "misfire", continuous: true, supported: true, complete: true },
          { id: "fuel", continuous: true, supported: true, complete: true },
          { id: "components", continuous: true, supported: true, complete: true },
          { id: "catalyst", continuous: false, supported: true, complete: true },
          { id: "heated_catalyst", continuous: false, supported: false, complete: false },
          { id: "evap", continuous: false, supported: true, complete: false },
          { id: "secondary_air", continuous: false, supported: false, complete: false },
          { id: "ac_refrigerant", continuous: false, supported: false, complete: false },
          { id: "o2_sensor", continuous: false, supported: true, complete: true },
          { id: "o2_heater", continuous: false, supported: true, complete: true },
          { id: "egr", continuous: false, supported: false, complete: false },
        ],
      },
      freeze: {
        dtc: "P0174",
        values: [
          { id: "fuel_sys1", unit: "", value: 2 },
          { id: "load", unit: "%", value: 25.1 },
          { id: "ect", unit: "°C", value: 82 },
          { id: "stft1", unit: "%", value: 21.9 },
          { id: "ltft1", unit: "%", value: 15.6 },
          { id: "rpm", unit: "rpm", value: 2500 },
          { id: "speed", unit: "km/h", value: 70 },
          { id: "tps", unit: "%", value: 14.9 },
        ],
      },
    },
  ],
};

const listeners = {
  progress: new Set<(p: Progress) => void>(),
  sample: new Set<(s: Sample) => void>(),
  probe: new Set<(p: { done: number; total: number }) => void>(),
};

let timer: number | null = null;
let mockConsultTimer = 0;
let mockConsultT = 0;
let mockConsultI = 0;
const consultSampleListeners = new Set<(s: { t: number; cid: number; data: number[] }) => void>();
const consultEndListeners = new Set<(e: { file: string | null; error: null }) => void>();
let mockProbeStop = false;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function recording(): LoadedRecording {
  const ids = ["rpm", "ect", "stft1", "ltft1", "o2_b1s1", "o2_b2s1", "maf"];
  const series = ids.map((id) => {
    const t: number[] = [];
    const v: number[] = [];
    for (let ms = 0; ms <= 120_000; ms += 700) {
      t.push(ms);
      v.push(value(id, ms));
    }
    return { id, unit: PARAMS.find((p) => p.id === id)?.unit ?? "", t, v };
  });
  return {
    header: {
      startedAt: "2026-12-01T12:00:00+07:00",
      source: "simulator",
      simulated: true,
      protocol: "iso14230-fast",
      ecu: 0x10,
      vin: info.vin,
      app: "0.1.0",
    },
    series,
    marks: [[45_000, "2500 rpm"]],
    events: [
      [70_000, "link-lost"],
      [74_000, "link-restored"],
    ],
    codes: [[90_000, ["P0455", "P0174"], ["P0456"]]],
    durationMs: 120_000,
    cutOff: false,
    skippedLines: 0,
  };
}

export const mockBackend: Backend = {
  listPorts: async () => [
    { name: "COM3", description: "FT232R USB UART", chip: "ftdi", vid: 0x0403, pid: 0x6001 },
    { name: "COM1", description: null, chip: null, vid: null, pid: null },
  ],
  connect: async () => {
    for (const stage of ["wake", "pids", "info"] as const) {
      listeners.progress.forEach((f) => f({ stage }));
      await wait(400);
    }
    return info;
  },
  disconnect: async () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
    return null;
  },
  readCodes: async () => {
    await wait(500);
    return codes;
  },
  saveFile: async (_kind, name) => {
    await wait(200);
    return name;
  },
  consultLiveStart: async (cids, record, unit) => {
    await wait(300);
    // C-14 demo: the bytes the FX35 TCM and AWD ECU gave with the engine off (2026-12-05); zeros elsewhere.
    const unitData: Record<number, number[]> | null =
      unit === "tcm" ? { 0x110b: [0x41], 0x110c: [0x44], 0x110d: [0x7b], 0x110e: [0x6b], 0x110f: [0x91], 0x1110: [0x03], 0x1111: [0x66], 0x1112: [0x99], 0x1113: [0x94], 0x1114: [0x9c], 0x1115: [0x03], 0x1116: [0x03], 0x1117: [0x66], 0x1118: [0x99], 0x1119: [0x94], 0x111a: [0x9c], 0x111b: [0x03], 0x111d: [0x08], 0x111e: [0x49], 0x111f: [0x40], 0x112b: [0x41], 0x112c: [0x44], 0x112d: [0x7b], 0x112e: [0x6b], 0x113b: [0x03], 0x1202: [0x01, 0x93], 0x1203: [0xfe, 0x20], 0x1204: [0xfe, 0xfe], 0x1205: [0x01, 0x27], 0x1206: [0xfe, 0xec], 0x1207: [0xfe, 0xf9], 0x1301: [0x00, 0x1f], 0x1302: [0x00, 0x3f], 0x1303: [0x02, 0x3f], 0x1304: [0x00, 0x7f], 0x1305: [0x01, 0x3f], 0x1306: [0x60, 0xe0], 0x1307: [0x01, 0xff], 0x1308: [0x00, 0xe2], 0x1309: [0x42, 0xc7], 0x130a: [0x84, 0xff], 0x130b: [0x00, 0xff], 0x130d: [0x00, 0xff], 0x130f: [0x00, 0xff], 0x1310: [0x00, 0xff], 0x1311: [0x5f, 0x7f], 0x1321: [0x00, 0xff], 0x1322: [0x00, 0x0f] } : unit === "abs" ? { 0x1101: [0x00], 0x1102: [0x00], 0x1103: [0x00], 0x1104: [0x00], 0x1105: [0x00], 0x1115: [0x00], 0x1117: [0x00], 0x1118: [0x94], 0x111a: [0x80], 0x1201: [0x00, 0x00], 0x1202: [0x00, 0xd0], 0x1209: [0x00, 0x00], 0x1301: [0x00, 0x0f], 0x1302: [0x00, 0x0f], 0x1303: [0x00, 0xfe], 0x1305: [0x00, 0x37], 0x1306: [0x00, 0xff], 0x1307: [0x00, 0x07], 0x1308: [0x02, 0x33], 0x1309: [0x3c, 0xbc], 0x130a: [0x50, 0xff], 0x130d: [0x00, 0x06], 0x130f: [0x01, 0xff], 0x1310: [0x00, 0x8c], 0x1312: [0x00, 0x0f], 0x1313: [0x04, 0x04] } : unit === "awd" ? { 0x1106: [0x5f], 0x110b: [0xf8], 0x110c: [0xf8], 0x110e: [0xfe], 0x110f: [0xff], 0x1301: [0x10, 0x30], 0x1302: [0x04, 0x0c], 0x1303: [0x00, 0x3f], 0x1304: [0x00, 0x3f], 0x1305: [0xc0, 0xfd], 0x1306: [0x00, 0x1f] } : null;
    mockConsultTimer = window.setInterval(() => {
      mockConsultT += 130;
      const cid = parseInt(cids[mockConsultI++ % cids.length], 16);
      const rpm = 650 + Math.round(Math.sin(mockConsultT / 2000) * 30);
      // 13xx: the FX35 answers with the engine off (2026-12-04), the brake bits following a made-up pedal.
      const brake = Math.floor(mockConsultT / 3000) % 2;
      const sw: Record<number, number[]> = {
        0x1302: [0x05, 0x3f], 0x1303: [0xf0, 0xf0], 0x1304: [0x90, 0x90], 0x1305: [0x68 | (brake << 2), 0x44],
        0x1307: [0x00, 0x42], 0x1308: [0x00, 0x08], 0x1309: [0x10, 0x02], 0x130a: [0x10, 0x10],
        0x130b: [0x00, 0x0f], 0x130c: [0x40, 0x65], 0x130d: [brake ? 0x20 : 0x10, 0x3f], 0x130e: [0x00, 0x3f],
        0x130f: [0xdf, 0xff], 0x1310: [0x01, 0x03], 0x1313: [0x00, 0x07],
        // 15xx as the FX35 answered on 2026-12-05.
        0x1502: [0x01, 0x09], 0x1503: [0x00, 0xff], 0x1504: [0x10, 0x3f], 0x1505: [0x00, 0x09], 0x1506: [0x00, 0xff],
        0x1507: [0x00, 0x3f], 0x1508: [0x01, 0x09], 0x1509: [0x00, 0x3f], 0x150a: [0x00, 0xff],
      };
      // AWD demo: a drive that speeds up and slows down, with rear wheel spin on each hard start.
      const phase = (mockConsultT / 1000) % 20;
      const kmh = phase < 10 ? phase * 6 : (20 - phase) * 6;
      const spin = phase > 0.5 && phase < 2.5 ? 1.15 : 1;
      const turn = Math.sin(mockConsultT / 4000) * 0.03;
      const w = (k: number) => {
        const v = Math.max(0, Math.round(k * 256));
        return [v >> 8, v & 0xff];
      };
      const awd: Record<number, number[]> = {
        0x1202: w(kmh * (1 - turn)), 0x1203: w(kmh * (1 + turn)), 0x1204: w(kmh * spin * (1 - turn)), 0x1205: w(kmh * spin * (1 + turn)),
        0x1110: [spin > 1 ? 0x58 : 0x00], 0x1109: [phase < 3 ? 0xc8 : phase < 10 ? 0x30 : 0x00],
        0x1301: [phase > 15 ? 0x20 : 0x30, 0x30], 0x1305: [spin > 1 ? 0xc8 : 0xc0, 0xfd],
      };
      // TCM demo: the same drive through the gears (ratios from AT-351), lock-up above 50 km/h in 5th.
      const ratios = [3.54, 2.264, 1.472, 1.0, 0.834];
      const p60 = (mockConsultT / 1000) % 60;
      const tk = p60 < 30 ? p60 * 2.2 : (60 - p60) * 2.2;
      const gear = tk < 12 ? 0 : tk < 25 ? 1 : tk < 38 ? 2 : tk < 50 ? 3 : 4;
      const out = tk * 29;
      const turb = out * ratios[gear];
      const locked = gear === 4;
      const eng = locked ? turb : turb + 250 - tk * 2;
      const tcm: Record<number, number[]> = {
        0x1101: [Math.round(tk)], 0x1102: [Math.round(tk)], 0x1103: [Math.round(out / 32)], 0x1104: [Math.round(turb / 32)],
        0x1107: [Math.round(Math.max(650, eng) / 32)], 0x111c: [Math.round(ratios[gear] * 64)], 0x130b: [gear, 0xff],
        0x1110: [locked ? 0x40 : 0x03], 0x110b: [0x41 + Math.floor(mockConsultT / 20000)],
      };
      // ABS demo, standing: the wheel turned slowly from lock to lock, the brake pressed now and then.
      const steer = Math.round(Math.sin(mockConsultT / 3000) * 5000);
      const st = steer < 0 ? steer + 0x10000 : steer;
      const abs: Record<number, number[]> = {
        0x1208: [st >> 8, st & 0xff],
        0x1209: brake ? [0x01, 0x40] : [0x00, 0x00],
        0x1303: [brake ? 0x02 : 0x00, 0xfe],
      };
      const data = unitData
        ? (unit === "awd" ? awd[cid] : unit === "tcm" ? tcm[cid] : unit === "abs" ? abs[cid] : undefined) ?? unitData[cid] ?? (cid >= 0x1200 ? [0x00, 0x00] : [0x00])
        : cid === 0x1201
          ? [(rpm / 12.5) >> 8, Math.round(rpm / 12.5) & 0xff]
          : sw[cid] ?? (cid >= 0x1400 ? [0x00] : cid >= 0x1200 ? [0x01, 0x2c] : [0x81]);
      consultSampleListeners.forEach((f) => f({ t: mockConsultT, cid, data }));
    }, 130);
    return record ? `2026-12-04 20-00-00${unit ? ` ${unit.toUpperCase()}` : ""} live.csv` : null;
  },
  consultClear: async (unit) => {
    await wait(1500);
    const before = unit === "tcm" ? [{ code: "P1701", bytes: "17 01 00" }] : [];
    return { unit, answered: true, before, cleared: true, refused: null, clearRaw: "54", after: [], report: `2026-12-04 20-00-00 ${unit.toUpperCase()} clear.txt` };
  },
  consultLiveStop: async () => {
    window.clearInterval(mockConsultTimer);
    consultEndListeners.forEach((f) => f({ file: null, error: null }));
  },
  onConsultSample: (f) => {
    consultSampleListeners.add(f);
    return () => consultSampleListeners.delete(f);
  },
  onConsultLiveEnded: (f) => {
    consultEndListeners.add(f);
    return () => consultEndListeners.delete(f);
  },
  readCvn: async () => {
    await wait(1500);
    return ["1234ABCD"];
  },
  readTests: async () => {
    await wait(400);
    return {
      supported: [[0x10, [0x01, 0x02, 0x05, 0x06, 0x07, 0x09, 0x29, 0x2a]]],
      results: [
        { ecu: 0x10, tid: 0x01, cid: 0x01, value: 64, limit: 512, min: false, within: true },
        { ecu: 0x10, tid: 0x02, cid: 0x81, value: 768, limit: 256, min: true, within: true },
        { ecu: 0x10, tid: 0x05, cid: 0x03, value: 80, limit: 200, min: false, within: true },
        { ecu: 0x10, tid: 0x06, cid: 0x83, value: 0, limit: 0, min: true, within: true },
        { ecu: 0x10, tid: 0x07, cid: 0x03, value: 260, limit: 200, min: false, within: false },
        { ecu: 0x10, tid: 0x09, cid: 0x04, value: 120, limit: 400, min: false, within: true },
        { ecu: 0x10, tid: 0x29, cid: 0x08, value: 32, limit: 256, min: false, within: true },
        { ecu: 0x10, tid: 0x2a, cid: 0x88, value: 144, limit: 16, min: true, within: true },
      ],
      file: "2026-12-04 17-00-00.txt",
      readAt: "17:00:00",
    };
  },
  clearCodes: async () => {
    await wait(600);
    const cleared = {
      ...codes,
      ecus: codes.ecus.map((e) => ({ ...e, stored: [], pending: [], freeze: null })),
    };
    return { ecus: [{ address: 0x10, refused: null }], codes: cleared };
  },
  consultProbe: async (kind) => {
    mockProbeStop = false;
    let done = 0;
    for (; done <= 290 && !mockProbeStop; done += 10) {
      listeners.probe.forEach((f) => f({ done, total: 290 }));
      await wait(60);
    }
    const end = mockProbeStop ? ("stopped" as const) : ("complete" as const);
    const lastCid = kind === "short" ? null : "130D";
    return kind !== "short"
      ? { file: "2026-12-01 12-10-00 CIDs.txt", kind, answered: true, ecuId: "SIM01", localIds: 0, listed: 2, cids: 2, end, lastCid, restarts: [] }
      : { file: "2026-12-01 12-05-00.txt", kind, answered: true, ecuId: "SIM01", localIds: 3, listed: 0, cids: 0, end, lastCid, restarts: [] };
  },
  consultCodes: async (unit) => {
    await wait(1200);
    const codes = unit === "ecm" ? [{ code: "P0327", bytes: "03 27 00" }] : unit === "tcm" ? [{ code: "P1701", bytes: "17 01 00" }] : [];
    return { unit, answered: true, refused: null, raw: "E3 ...", codes, obd: unit === "ecm" ? ["P0327 (pending)"] : [], report: `2026-12-06 21-40-00 ${unit.toUpperCase()} codes.txt` };
  },
  consultStop: async () => {
    mockProbeStop = true;
  },
  onProbeProgress: (f) => {
    listeners.probe.add(f);
    return () => listeners.probe.delete(f);
  },
  startLive: async (pids, record) => {
    const start = Date.now();
    let i = 0;
    if (timer !== null) clearInterval(timer);
    const has = (p: number) => pids.includes(p);
    const held = has(0x03) ? 0 : has(0x0d) ? null : has(0x14) ? 2000 : has(0x10) && has(0x04) ? 2500 : null;
    timer = window.setInterval(() => {
      const pid = pids[i++ % pids.length];
      const t = Date.now() - start;
      const values = PARAMS.filter((p) => p.pid === pid).map((p) => [p.id, value(p.id, t, held)] as [string, number]);
      listeners.sample.forEach((f) => f({ t, values, errors: 0 }));
    }, 90);
    return record ? "2026-12-01 12-00-00.shrec" : null;
  },
  stopLive: async () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
    return "2026-12-01 12-00-00.shrec";
  },
  addMark: async () => 0,
  listRecordings: async () => [
    {
      file: "2026-12-01 12-00-00.shrec",
      startedAt: "2026-12-01T12:00:00+07:00",
      durationMs: 120_000,
      simulated: true,
      vin: info.vin,
      sizeBytes: 48_000,
      cutOff: false,
    },
  ],
  loadRecording: async () => recording(),
  deleteRecording: async () => {},
  trimRecording: async () => {},
  openFolder: async () => {},
  exportBundle: async () => "Shindan 0.1.0 2026-12-01 12-00.zip",
  appLog: async () => {},
  onProgress: (f) => {
    listeners.progress.add(f);
    return () => listeners.progress.delete(f);
  },
  onSample: (f) => {
    listeners.sample.add(f);
    return () => listeners.sample.delete(f);
  },
  onLiveEnded: () => () => {},
  onConnectionLost: () => () => {},
  onLink: () => () => {},
  onRecordingFailed: () => () => {},
};
