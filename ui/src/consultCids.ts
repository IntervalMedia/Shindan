// Consult II parameters C-10 reads on the FX35 ECM, by CID: what the ECM lists itself in its CID
// bitmaps (1100, 1120, 1140, 1160, 1200, 1220) plus a few more that answered (docs/protocol.md §11.8).
// Names are the manual's Data Monitor items (EC-137…EC-140). Status:
// "checked" — matched OBD or the manual on this car (docs/DIARY.md, 2026-12-04 evening);
// "candidate" — name and formula from public Nissan maps (OBDb 350Z/Murano, the Nissan service-22
//   list, CVTz50), collected in docs/protocol.md §11.7; still to be checked here;
// "raw" — no reliable formula: the bytes as they come (a name with "?" is only a lead).
// `ref` is a manual value to check against, with its page and condition.

export type CidStatus = "checked" | "candidate" | "raw";

export interface CidInfo {
  cid: number;
  name: string;
  unit: string;
  status: CidStatus;
  /// Value from the data bytes; absent for "raw".
  decode?: (d: number[]) => number;
  digits?: number;
  ref?: string;
  /// Shown as bits (switches and status flags), not as a number.
  bits?: boolean;
}

const u16 = (d: number[]) => (d.length >= 2 ? d[0] * 256 + d[1] : d[0] ?? 0);
const a = (d: number[]) => d[0] ?? 0;
const s8 = (d: number[]) => (a(d) > 127 ? a(d) - 256 : a(d));
const raw = (cid: number, name: string, ref?: string): CidInfo => ({ cid, name, unit: "", status: "raw", ref });
const bits = (cid: number): CidInfo => ({ cid, name: hexCid(cid), unit: "", status: "raw", bits: true });
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/// Listed by the ECM in its bitmaps 1300 and 1400 (C-11). 13xx holds switches on other Nissans.
export const CIDS_13 = [0x1302, 0x1303, 0x1304, 0x1305, ...range(0x1307, 0x1310), 0x1313];
export const CIDS_14 = [...range(0x1401, 0x140d), ...range(0x1410, 0x141d)];

export const LIVE_CIDS: CidInfo[] = [
  { cid: 0x1201, name: "ENG SPEED", unit: "rpm", status: "checked", decode: (d) => u16(d) * 12.5, ref: "OBD 0C; EC-98: 650 ± 50 rpm, warm idle" },
  { cid: 0x1101, name: "COOLAN TEMP/S", unit: "°C", status: "checked", decode: (d) => a(d) - 50, ref: "OBD 05" },
  { cid: 0x1106, name: "INT/A TEMP SE", unit: "°C", status: "checked", decode: (d) => a(d) - 50, ref: "OBD 0F" },
  { cid: 0x1209, name: "MASS AIRFLOW", unit: "g/s", status: "checked", decode: (d) => u16(d) * 0.01, digits: 2, ref: "OBD 10; EC-139: 2.0–6.0 g/s at idle" },
  { cid: 0x1204, name: "MAS A/F SE-B1", unit: "V", status: "checked", decode: (d) => u16(d) / 200, digits: 2, ref: "EC-184: about 0.4 V engine off; EC-138: 1.1–1.5 V at idle" },
  { cid: 0x1206, name: "INJ PULSE-B1", unit: "ms", status: "checked", decode: (d) => u16(d) * 0.01, digits: 2, ref: "EC-139: 2.0–3.0 ms at idle" },
  { cid: 0x1207, name: "INJ PULSE-B2", unit: "ms", status: "checked", decode: (d) => u16(d) * 0.01, digits: 2, ref: "EC-139: 2.0–3.0 ms at idle" },
  { cid: 0x1208, name: "B/FUEL SCHDL", unit: "ms", status: "checked", decode: (d) => u16(d) / 2048, digits: 2, ref: "EC-138: 2.5–3.5 ms at idle" },
  { cid: 0x1123, name: "A/F ALPHA-B1", unit: "%", status: "checked", decode: a, ref: "EC-138: 54–155 % at 2000 rpm; 100 = no correction" },
  { cid: 0x1124, name: "A/F ALPHA-B2", unit: "%", status: "checked", decode: a, ref: "EC-138: 54–155 % at 2000 rpm; 100 = no correction" },
  { cid: 0x110a, name: "IGN TIMING", unit: "°", status: "checked", decode: (d) => 110 - a(d), ref: "OBD 0E; EC-139: 13–18° BTDC at idle" },
  { cid: 0x1117, name: "CAL/LD VALUE", unit: "%", status: "checked", decode: (d) => (a(d) * 100) / 255, digits: 1, ref: "OBD 04; EC-139: 5–35 %" },
  { cid: 0x120f, name: "THRTL SEN 1", unit: "V", status: "checked", decode: (d) => u16(d) / 200, digits: 2, ref: "EC-138: over 0.36 V released, under 4.75 V pressed" },
  { cid: 0x1210, name: "THRTL SEN 2", unit: "V", status: "candidate", decode: (d) => u16(d) / 200, digits: 2, ref: "EC-138: over 0.36 V released, under 4.75 V pressed" },
  { cid: 0x120d, name: "ACCEL SEN 1", unit: "V", status: "checked", decode: (d) => u16(d) / 200, digits: 2, ref: "EC-138: 0.5–1.0 V released, 4.0–4.8 V pressed (engine off)" },
  { cid: 0x120e, name: "ACCEL SEN 2", unit: "V", status: "candidate", decode: (d) => u16(d) / 200, digits: 2, ref: "EC-138: 0.3–1.2 V released, 3.9–4.8 V pressed (engine off)" },
  { cid: 0x1135, name: "INT/V TIM (B1)", unit: "°CA", status: "checked", decode: (d) => a(d) / 2 - 64, digits: 1, ref: "EC-139: −5…5 °CA at idle" },
  { cid: 0x1137, name: "INT/V TIM (B2)?", unit: "°CA", status: "candidate", decode: (d) => a(d) / 2 - 64, digits: 1 },
  { cid: 0x1138, name: "INT/V SOL (B1)", unit: "%", status: "candidate", decode: (d) => (a(d) * 25) / 64, digits: 1, ref: "EC-139: 0–2 % at idle" },
  { cid: 0x1139, name: "INT/V SOL (B2)", unit: "%", status: "candidate", decode: (d) => (a(d) * 25) / 64, digits: 1, ref: "EC-139: 0–2 % at idle" },
  { cid: 0x1110, name: "PURG VOL C/V", unit: "%", status: "candidate", decode: (d) => a(d) / 2, digits: 1, ref: "EC-139: 0 % at idle" },
  { cid: 0x1115, name: "EVAP SYS PRES", unit: "V", status: "candidate", decode: (d) => a(d) / 50, digits: 2, ref: "EC-138: about 1.8–4.8 V, ignition on" },
  { cid: 0x1103, name: "BATTERY VOLT", unit: "V", status: "candidate", decode: (d) => a(d) * 0.08, digits: 2, ref: "EC-138: 11–14 V engine off" },
  { cid: 0x1111, name: "FUEL T/TMP SE", unit: "°C", status: "candidate", decode: (d) => a(d) - 50 },
  { cid: 0x1102, name: "VHCL SPEED SE", unit: "km/h", status: "candidate", decode: (d) => a(d) * 2, ref: "OBD 0D" },
  { cid: 0x1114, name: "Fuel level?", unit: "%", status: "candidate", decode: (d) => (a(d) * 100) / 255, digits: 0 },
  { cid: 0x112d, name: "Timing correction?", unit: "°", status: "candidate", decode: s8 },
  { cid: 0x1203, name: "TRVL AFTER MIL", unit: "km", status: "candidate", decode: u16, ref: "OBD 21" },
  { cid: 0x1223, name: "AC PRESS SEN", unit: "V", status: "candidate", decode: (d) => u16(d) / 200, digits: 2 },
  { cid: 0x122b, name: "SET VHCL SPD", unit: "km/h", status: "candidate", decode: (d) => (u16(d) * 9) / 160, digits: 0 },
  { cid: 0x111a, name: "HO2S2 (B1)", unit: "V", status: "checked", decode: (d) => a(d) / 100, digits: 2, ref: "OBD 15" },
  { cid: 0x1118, name: "HO2S1 (B1)", unit: "V", status: "checked", decode: (d) => a(d) / 100, digits: 2, ref: "OBD 14; switches about 0–1 V when warm" },
  { cid: 0x1119, name: "HO2S1 (B2)", unit: "V", status: "candidate", decode: (d) => a(d) / 100, digits: 2, ref: "OBD 18" },
  { cid: 0x111b, name: "HO2S2 (B2)", unit: "V", status: "candidate", decode: (d) => a(d) / 100, digits: 2, ref: "OBD 19" },
  raw(0x1125, "Long-term trim B1?"),
  raw(0x1126, "Long-term trim B2?"),
  raw(0x112e, "Idle speed correction?"),
  raw(0x1147, "Alpha lower limit B1?"),
  raw(0x1148, "Alpha upper limit B1?"),
  raw(0x1150, "O2SEN HTR DTY?"),
  raw(0x112b, "EVAP/OBD status?"),
  raw(0x1144, "EVAP/OBD status?"),
  raw(0x1146, "EVAP status?"),
  raw(0x1145, "1145"),
  raw(0x1159, "1159"),
  raw(0x115a, "115A"),
  raw(0x1163, "1163"),
  raw(0x120b, "120B"),
  raw(0x1219, "I/P PULLY SPD?"),
  raw(0x121a, "VEHICLE SPEED?"),
  raw(0x121b, "Idle base pulse, lower limit?"),
  raw(0x121c, "Idle base pulse, upper limit?"),
  raw(0x1221, "Idle MAF voltage, lower limit?"),
  raw(0x1222, "Idle MAF voltage, upper limit?"),
  raw(0x122a, "ASCD vehicle speed?"),
  raw(0x1107, "1107 (timing variant?)"),
  raw(0x1108, "1108 (timing variant?)"),
  raw(0x1109, "1109 (timing variant?)"),
  raw(0x1136, "1136"),
  ...CIDS_13.map(bits),
  ...CIDS_14.map(bits),
];

/// Chosen at first: the main engine values.
export const DEFAULT_LIVE = [
  0x1201, 0x1101, 0x1209, 0x1204, 0x1206, 0x1207, 0x1208, 0x1123, 0x1124, 0x110a, 0x1117, 0x120f, 0x120d, 0x1135, 0x1138, 0x1118, 0x111a,
];

export function hexCid(c: number): string {
  return c.toString(16).toUpperCase().padStart(4, "0");
}
export const hexBytes = (d: number[]) => d.map((b) => b.toString(16).toUpperCase().padStart(2, "0")).join(" ");
