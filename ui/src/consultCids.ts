// Consult II parameters C-10 reads on the FX35 ECM, by CID. Names are the manual's Data Monitor
// items (EC-137…EC-139). "checked": the value matched OBD on this car (docs/DIARY.md, 2026-12-04);
// "candidate": a formula from another Nissan, still to be checked against OBD or the manual;
// "raw": not known yet — the bytes as they come. The list is what the ECM itself advertises in its
// CID bitmaps (1100, 1120, 1140, 1160, 1200, 1220) plus a few more that answered.

export type CidStatus = "checked" | "candidate" | "raw";

export interface CidInfo {
  cid: number;
  name: string;
  unit: string;
  status: CidStatus;
  /// Value from the data bytes; absent for "raw".
  decode?: (d: number[]) => number;
  digits?: number;
}

const u16 = (d: number[]) => (d.length >= 2 ? d[0] * 256 + d[1] : d[0] ?? 0);
const a = (d: number[]) => d[0] ?? 0;

export const LIVE_CIDS: CidInfo[] = [
  { cid: 0x1201, name: "ENG SPEED", unit: "rpm", status: "candidate", decode: (d) => u16(d) * 12.5 },
  { cid: 0x1101, name: "COOLAN TEMP/S", unit: "°C", status: "checked", decode: (d) => a(d) - 50 },
  { cid: 0x1106, name: "INT/A TEMP SE", unit: "°C", status: "checked", decode: (d) => a(d) - 50 },
  { cid: 0x1209, name: "MASS AIRFLOW", unit: "g/s", status: "checked", decode: (d) => u16(d) * 0.01, digits: 2 },
  { cid: 0x1204, name: "MAS A/F SE-B1", unit: "V", status: "candidate", decode: (d) => u16(d) / 200, digits: 2 },
  { cid: 0x1206, name: "INJ PULSE-B1", unit: "ms", status: "candidate", decode: (d) => u16(d) * 0.01, digits: 2 },
  { cid: 0x1207, name: "INJ PULSE-B2", unit: "ms", status: "candidate", decode: (d) => u16(d) * 0.01, digits: 2 },
  { cid: 0x1208, name: "B/FUEL SCHDL", unit: "", status: "raw" },
  { cid: 0x1123, name: "A/F ALPHA-B1", unit: "%", status: "candidate", decode: a },
  { cid: 0x1124, name: "A/F ALPHA-B2", unit: "%", status: "candidate", decode: a },
  { cid: 0x1125, name: "1125 ?", unit: "", status: "raw" },
  { cid: 0x1126, name: "1126 ?", unit: "", status: "raw" },
  { cid: 0x1135, name: "INT/V TIM (B1)", unit: "°CA", status: "candidate", decode: (d) => a(d) / 2 - 64, digits: 1 },
  { cid: 0x1136, name: "1136 ?", unit: "", status: "raw" },
  { cid: 0x1137, name: "INT/V TIM (B2)", unit: "°CA", status: "candidate", decode: (d) => a(d) / 2 - 64, digits: 1 },
  { cid: 0x1107, name: "1107 (IGN TIMING?)", unit: "", status: "raw" },
  { cid: 0x1108, name: "1108 (IGN TIMING?)", unit: "", status: "raw" },
  { cid: 0x1109, name: "1109 (IGN TIMING?)", unit: "", status: "raw" },
  { cid: 0x110a, name: "110A (IGN TIMING?)", unit: "", status: "raw" },
  { cid: 0x120f, name: "THRTL SEN 1", unit: "V", status: "candidate", decode: (d) => u16(d) / 200, digits: 2 },
  { cid: 0x1210, name: "THRTL SEN 2", unit: "V", status: "candidate", decode: (d) => u16(d) / 200, digits: 2 },
  { cid: 0x120d, name: "ACCEL SEN 1", unit: "V", status: "candidate", decode: (d) => u16(d) / 200, digits: 2 },
  { cid: 0x120e, name: "ACCEL SEN 2", unit: "V", status: "candidate", decode: (d) => u16(d) / 200, digits: 2 },
  { cid: 0x1110, name: "PURG VOL C/V", unit: "%", status: "candidate", decode: (d) => a(d) / 2, digits: 1 },
  { cid: 0x1103, name: "BATTERY VOLT", unit: "V", status: "candidate", decode: (d) => a(d) * 0.08, digits: 2 },
  { cid: 0x1111, name: "FUEL T/TMP SE", unit: "°C", status: "candidate", decode: (d) => a(d) - 50 },
  { cid: 0x1102, name: "VHCL SPEED SE", unit: "km/h", status: "candidate", decode: (d) => a(d) * 2 },
  { cid: 0x1114, name: "1114 ?", unit: "", status: "raw" },
  { cid: 0x1115, name: "1115 ?", unit: "", status: "raw" },
  { cid: 0x1117, name: "1117 ?", unit: "", status: "raw" },
  { cid: 0x1118, name: "1118 ?", unit: "", status: "raw" },
  { cid: 0x1119, name: "1119 ?", unit: "", status: "raw" },
  { cid: 0x111a, name: "111A ?", unit: "", status: "raw" },
  { cid: 0x111b, name: "111B ?", unit: "", status: "raw" },
  { cid: 0x112b, name: "112B ?", unit: "", status: "raw" },
  { cid: 0x112d, name: "112D ?", unit: "", status: "raw" },
  { cid: 0x112e, name: "112E ?", unit: "", status: "raw" },
  { cid: 0x1138, name: "1138 ?", unit: "", status: "raw" },
  { cid: 0x1139, name: "1139 ?", unit: "", status: "raw" },
  { cid: 0x1144, name: "1144 ?", unit: "", status: "raw" },
  { cid: 0x1145, name: "1145 ?", unit: "", status: "raw" },
  { cid: 0x1146, name: "1146 ?", unit: "", status: "raw" },
  { cid: 0x1147, name: "1147 ?", unit: "", status: "raw" },
  { cid: 0x1148, name: "1148 ?", unit: "", status: "raw" },
  { cid: 0x1150, name: "1150 ?", unit: "", status: "raw" },
  { cid: 0x1159, name: "1159 ?", unit: "", status: "raw" },
  { cid: 0x115a, name: "115A ?", unit: "", status: "raw" },
  { cid: 0x1163, name: "1163 ?", unit: "", status: "raw" },
  { cid: 0x1203, name: "1203 ?", unit: "", status: "raw" },
  { cid: 0x120b, name: "120B ?", unit: "", status: "raw" },
  { cid: 0x1219, name: "1219 ?", unit: "", status: "raw" },
  { cid: 0x121a, name: "121A ?", unit: "", status: "raw" },
  { cid: 0x121b, name: "121B ?", unit: "", status: "raw" },
  { cid: 0x121c, name: "121C ?", unit: "", status: "raw" },
  { cid: 0x1221, name: "1221 ?", unit: "", status: "raw" },
  { cid: 0x1222, name: "1222 ?", unit: "", status: "raw" },
  { cid: 0x1223, name: "1223 ?", unit: "", status: "raw" },
  { cid: 0x122a, name: "122A ?", unit: "", status: "raw" },
  { cid: 0x122b, name: "122B ?", unit: "", status: "raw" },
];

export const DEFAULT_LIVE = [0x1201, 0x1101, 0x1209, 0x1204, 0x1206, 0x1207, 0x1208, 0x1123, 0x1124, 0x1135, 0x1137, 0x1107, 0x1108, 0x1109, 0x110a, 0x120f];

export const hexCid = (c: number) => c.toString(16).toUpperCase().padStart(4, "0");
export const hexBytes = (d: number[]) => d.map((b) => b.toString(16).toUpperCase().padStart(2, "0")).join(" ");
