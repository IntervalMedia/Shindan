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
  /// Shown as hex bytes, not as a number (14xx: meaning unknown).
  hex?: boolean;
  /// 13xx: two bytes, A = states and B = which bits the ECM supports (b0 = LSB); names of the bits
  /// by number. Unnamed supported bits are shown by number.
  switches?: Record<number, string>;
  /// Data Monitor name, when `name` is a readable one in the interface language (cidLabels.ts).
  dm?: string;
  /// Bits seen change with the matching action on this car (docs/DIARY.md, 2026-12-05): 1 = on.
  seen?: number[];
}

// A short answer gives NaN, never a plausible number from part of the bytes.
const u16 = (d: number[]) => (d.length >= 2 ? d[0] * 256 + d[1] : NaN);
const a = (d: number[]) => (d.length >= 1 ? d[0] : NaN);
const s8 = (d: number[]) => (a(d) > 127 ? a(d) - 256 : a(d));
const raw = (cid: number, name: string, ref?: string): CidInfo => ({ cid, name, unit: "", status: "raw", ref });
const stored = (cid: number): CidInfo => ({ cid, name: hexCid(cid), unit: "", status: "raw", hex: true, ref: "freeze frame?" });
/// Freeze frame (research of 2026-12-06: a public K-line definition for the Nissan ECM at address 10
/// and a Note engine capture; EC-72…73). Not checked on the FX35: all 00 while no code is stored.
const ffRef = "freeze frame, EC-72…73";
const ff = (cid: number, name: string, unit: string, decode: (d: number[]) => number, digits = 0): CidInfo => ({
  cid,
  name,
  unit,
  status: "candidate",
  decode,
  digits,
  ref: ffRef,
});
const ffRaw = (cid: number, name: string, ref = ffRef): CidInfo => ({ cid, name, unit: "", status: "raw", hex: true, ref });
const FF_14: Record<number, CidInfo> = {
  0x1401: ffRaw(0x1401, "DTC (high byte)"),
  0x1402: ffRaw(0x1402, "DTC (low byte)"),
  0x1403: ffRaw(0x1403, "FUEL SYS-B1", "01 OL warm-up, 02 CL, 04 OL load, 08 OL fault, 10 CL fault"),
  0x1404: ffRaw(0x1404, "FUEL SYS-B2", "01 OL warm-up, 02 CL, 04 OL load, 08 OL fault, 10 CL fault"),
  0x1405: ff(0x1405, "CAL/LD VALUE", "%", (d) => (a(d) * 100) / 255),
  0x1406: ff(0x1406, "COOLANT TEMP", "°C", (d) => a(d) - 40),
  0x1407: ff(0x1407, "L-FUEL TRM-B1", "%", (d) => (a(d) * 200) / 256),
  0x1408: ff(0x1408, "L-FUEL TRM-B2", "%", (d) => (a(d) * 200) / 256),
  0x1409: ff(0x1409, "S-FUEL TRM-B1", "%", (d) => (a(d) * 200) / 256),
  0x140a: ff(0x140a, "S-FUEL TRM-B2", "%", (d) => (a(d) * 200) / 256),
  0x140b: ff(0x140b, "ENGINE SPEED (high)", "rpm", (d) => a(d) * 64),
  0x140c: ff(0x140c, "ENGINE SPEED (low)", "rpm", (d) => a(d) / 4),
  0x140d: ff(0x140d, "VEHICLE SPEED", "km/h", a),
  0x1410: ff(0x1410, "B/FUEL SCHDL", "ms", (d) => a(d) / 8, 1),
  0x1411: ff(0x1411, "INT/A TEMP SE", "°C", (d) => a(d) - 50),
};
const sw = (cid: number, name: string, switches: Record<number, string>, ref?: string, seen?: number[]): CidInfo => ({
  cid,
  name,
  unit: "",
  status: "candidate",
  switches,
  ref,
  seen,
});
/// 15xx: the same two-byte layout as 13xx (A = states, B = supported bits); meaning unknown.
const sw15 = (cid: number): CidInfo => ({ cid, name: hexCid(cid), unit: "", status: "raw", switches: {}, ref: "switches?" });

/// 13xx switch and status bits: names are the manual's Data Monitor items (EC-128…EC-131), bit
/// positions from an older Nissan catalog and later Nissan CAN definitions (docs/protocol.md §11.7).
/// Candidates until each bit is seen change on this car.
const SWITCHES: CidInfo[] = [
  sw(0x1302, "Switches: throttle, P/N, A/C, loads", { 0: "CLSD THL POS", 1: "START SIGNAL", 2: "P/N POSI SW", 3: "PW/ST SIGNAL", 4: "AIR COND SIG", 5: "LOAD SIGNAL" }, "EC-129", [2]),
  sw(0x1303, "O2 sensors rich/lean", { 4: "HO2S2 MNTR (B2)", 5: "HO2S2 MNTR (B1)", 6: "HO2S1 MNTR (B2)", 7: "HO2S1 MNTR (B1)" }, "EC-128"),
  sw(0x1304, "Ignition, heater fan", { 4: "HEATER FAN SW", 7: "IGNITION SW" }, "EC-129", [4]),
  sw(0x1305, "Brake, idle learning", { 2: "BRAKE SW", 6: "IDL A/V LEARN" }, "EC-129, EC-130", [2]),
  sw(0x1307, "A/C relay", { 1: "Idle control?", 6: "AIR COND RLY" }, "EC-130"),
  sw(0x1308, "Fuel pump relay", { 3: "FUEL PUMP RLY" }, "EC-130"),
  sw(0x1309, "EVAP vent valve", { 1: "VENT CONT/V" }, "EC-130"),
  sw(0x130a, "Throttle relay", { 4: "THRTL RELAY" }, "EC-130"),
  sw(0x130b, "O2 sensor heaters", { 0: "HO2S2 HTR (B2)", 1: "HO2S2 HTR (B1)", 2: "HO2S1 HTR (B2)", 3: "HO2S1 HTR (B1)" }, "EC-130"),
  sw(0x130c, "Readiness (SRT)", { 0: "Catalyst", 2: "EVAP", 5: "HO2S", 6: "HO2S HTR" }, "EC-74; OBD 01"),
  sw(0x130d, "ASCD switches, brake", { 0: "MAIN SW", 1: "CANCEL SW", 2: "RESUME/ACC SW", 3: "SET SW", 4: "BRAKE SW1", 5: "BRAKE SW2" }, "EC-130, EC-131", [4, 5]),
  sw(0x130e, "ASCD, A/T overdrive", { 0: "VHCL SPD CUT", 1: "LO SPEED CUT", 2: "CRUISE LAMP", 3: "AT OD MONITOR", 4: "AT OD CANCEL", 5: "SET LAMP" }, "EC-131"),
  sw(0x130f, "Communication status?", { 0: "Initial?", 1: "Transmit?", 2: "TCM?", 3: "VDC/TCS/ABS?", 4: "Meter?", 5: "ICC?", 6: "BCM?", 7: "IPDM E/R?" }),
  sw(0x1310, "1310", {}),
  sw(0x1313, "Cooling fan", { 0: "COOLING FAN HI?", 1: "COOLING FAN MID?", 2: "COOLING FAN LO?" }, "EC-130, EC-140"),
];
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/// Listed by the ECM in its bitmaps 1300 and 1400 (C-11): 13xx switch and status bits, 14xx most
/// likely the freeze frame (older Nissan K-line scanners list 2214 as freeze-frame data).
export const CIDS_13 = [0x1302, 0x1303, 0x1304, 0x1305, ...range(0x1307, 0x1310), 0x1313];
export const CIDS_14 = [...range(0x1401, 0x140d), ...range(0x1410, 0x141d)];
/// Listed in the 1500 bitmap (2026-12-05): two bytes each, like 13xx.
export const CIDS_15 = range(0x1502, 0x150a);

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
  // Named in the research of 2026-12-06 (public K-line definition, address 10): same formula as 1135.
  { cid: 0x1163, name: "INT/V TIM (B2)", unit: "°CA", status: "candidate", decode: (d) => a(d) / 2 - 64, digits: 1, ref: "EC-137…139" },
  raw(0x120b, "Current DTC?"),
  raw(0x1219, "I/P PULLY SPD?"),
  raw(0x121a, "VEHICLE SPEED?"),
  raw(0x121b, "Idle base pulse, lower limit?"),
  raw(0x121c, "Idle base pulse, upper limit?"),
  raw(0x1221, "Idle MAF voltage, lower limit?"),
  raw(0x1222, "Idle MAF voltage, upper limit?"),
  raw(0x122a, "ASCD vehicle speed?"),
  ...SWITCHES,
  ...CIDS_14.map((c) => FF_14[c] ?? stored(c)),
  ...CIDS_15.map((c) =>
    c === 0x1504 ? { ...sw15(c), status: "candidate" as const, switches: { 0: "HO2S2 DIAG2 (B1)", 1: "HO2S2 DIAG2 (B2)" } } : sw15(c),
  ),
];

/// Chosen at first: the main engine values.
export const DEFAULT_LIVE = [
  0x1201, 0x1101, 0x1209, 0x1204, 0x1206, 0x1207, 0x1208, 0x1123, 0x1124, 0x110a, 0x1117, 0x120f, 0x120d, 0x1135, 0x1138, 0x1118, 0x111a,
];

/// Ready sets of parameters (docs/consult-tools.md): fewer CIDs, faster updates.
export const PRESETS: { id: string; cids: number[] }[] = [
  { id: "main", cids: DEFAULT_LIVE },
  { id: "idle", cids: [0x1201, 0x1101, 0x1209, 0x1204, 0x1206, 0x1207, 0x1208, 0x110a, 0x1117, 0x1123, 0x1124] },
  { id: "pedal", cids: [0x120d, 0x120e, 0x120f, 0x1210, 0x1302, 0x130a, 0x1201] },
  { id: "o2", cids: [0x1118, 0x111a, 0x1123, 0x1303, 0x1201, 0x1101] },
  { id: "vvt", cids: [0x1135, 0x1138, 0x1201, 0x1117] },
  { id: "load", cids: [0x1201, 0x1101, 0x1302, 0x1307, 0x1313, 0x1223, 0x1103] },
  { id: "stall", cids: [0x1201, 0x1209, 0x1103, 0x1308, 0x130a, 0x120d] },
  { id: "13xx", cids: CIDS_13 },
  { id: "14xx", cids: CIDS_14 },
  { id: "15xx", cids: CIDS_15 },
];


export function hexCid(c: number): string {
  return c.toString(16).toUpperCase().padStart(4, "0");
}
export const hexBytes = (d: number[]) => d.map((b) => b.toString(16).toUpperCase().padStart(2, "0")).join(" ");

/// Data length of a CID on the FX35 ECM (2026-12-04/05): 11xx and 14xx one byte, 12xx, 13xx and 15xx two.
/// An answer of another length is shown as invalid.
export function expectedLength(cid: number): number {
  const hi = cid >> 8;
  return hi === 0x12 || hi === 0x13 || hi === 0x15 ? 2 : 1;
}

/// The value as a number for the stall table and file, or null.
export function decoded(info: CidInfo, data: number[]): number | null {
  if (data.length !== expectedLength(info.cid) || !info.decode) return null;
  const v = info.decode(data);
  return Number.isFinite(v) ? v : null;
}

/// C-14 (research mode): live data from the transmission and AWD ECUs, exactly the CIDs each listed
/// on the FX35 (2026-12-05, docs/protocol.md §11.13); the same lists as `consult::TCM_LIVE_CIDS` and
/// `AWD_LIVE_CIDS`. Names and formulas are candidates from a public scanner's definitions for the
/// Nissan A/T ECU at address 18 and a Murano Z50 logger for the AWD ECU (§11.15), Data Monitor
/// names from AT-113…115 and TF-45; none is checked on this car yet. The rest: bytes and bits.
export type Unit = "ecm" | "tcm" | "awd" | "abs";
const unitRaw = (cid: number): CidInfo =>
  cid >> 8 === 0x13
    ? { cid, name: hexCid(cid), unit: "", status: "raw", switches: {} }
    : { cid, name: hexCid(cid), unit: "", status: "raw", hex: true };
const cand = (cid: number, name: string, unit: string, decode: (d: number[]) => number, digits = 0, ref = "AT-113…115"): CidInfo => ({
  cid,
  name,
  unit,
  status: "candidate",
  decode,
  digits,
  ref,
});
const rpm32 = (d: number[]) => a(d) * 32;
const amps = (d: number[]) => (a(d) * 0.65) / 128;
const TCM_NAMED: CidInfo[] = [
  // Checked 2026-12-06: matched GPS while driving.
  { ...cand(0x1101, "VHCL/S SE·A/T", "km/h", a, 0, "= GPS"), status: "checked" },
  { ...cand(0x1102, "VHCL/S SE·MTR", "km/h", a, 0, "= GPS"), status: "checked" },
  // Checked 2026-12-06 driving: equal in 4th, ratio 1104/1103 = 2.24, 1.48, 1.00, 0.83 in 2nd–5th.
  { ...cand(0x1103, "OUTPUT REV", "rpm", rpm32, 0, "= 1104 in 4th"), status: "checked" },
  { ...cand(0x1104, "TURBINE REV", "rpm", rpm32, 0, "= 1103 in 4th"), status: "checked" },
  cand(0x1105, "F SUN GW REV", "rpm", rpm32),
  cand(0x1106, "F CARR GR REV", "rpm", rpm32),
  { ...cand(0x1107, "ENGINE SPEED", "rpm", rpm32, 0, "= ECM 1201 at idle"), status: "checked" },
  // 130B GEAR checked below: 0–4 = 1st–5th, matching the ratio (2026-12-06).
  // Signed: negative when coasting (turbine faster than engine), 7F at the top (2026-12-06).
  cand(0x1108, "TC SLIP SPEED", "rpm", (d) => (a(d) > 127 ? a(d) - 256 : a(d)) * 2),
  cand(0x1109, "ACCELE POSI", "", (d) => (a(d) * 62) / 255, 1),
  cand(0x110a, "THROTTLE POSI", "", (d) => a(d) * 0.5, 1),
  cand(0x110b, "ATF TEMP 1", "°C", (d) => a(d) - 40),
  cand(0x110c, "ATF TEMP 2", "°C", (d) => a(d) - 40),
  cand(0x110d, "ATF TEMP SE 1", "V", (d) => a(d) * 0.02, 2, "AT-107…109"),
  cand(0x110e, "ATF TEMP SE 2", "V", (d) => a(d) * 0.02, 2, "AT-107…109"),
  cand(0x110f, "BATTERY VOLT", "V", (d) => a(d) * 0.08, 2),
  cand(0x1110, "TCC SOLENOID", "A", amps, 3),
  cand(0x1111, "LINE PRES SOL", "A", amps, 3),
  cand(0x1112, "I/C SOLENOID", "A", amps, 3),
  cand(0x1113, "FR/B SOLENOID", "A", amps, 3),
  cand(0x1114, "D/C SOLENOID", "A", amps, 3),
  cand(0x1115, "HLR/C SOL", "A", amps, 3),
  cand(0x1116, "TCC SOL MON", "A", amps, 3),
  cand(0x1117, "L/P SOL MON", "A", amps, 3),
  cand(0x1118, "I/C SOL MON", "A", amps, 3),
  cand(0x1119, "FR/B SOL MON", "A", amps, 3),
  cand(0x111a, "D/C SOL MON", "A", amps, 3),
  cand(0x111b, "HLR/C SOL MON", "A", amps, 3),
  // Published × 0.125; on the FX35 it is A / 64, the same as 1104 / 1103 in every gear (2026-12-06).
  { ...cand(0x111c, "GEAR RATIO", "", (d) => a(d) / 64, 2, "= 1104 / 1103; AT-351"), status: "checked" },
  { cid: 0x111d, name: "C/V CLB ID1", unit: "", status: "raw", hex: true, ref: "calibration ID" },
  { cid: 0x111e, name: "C/V CLB ID2", unit: "", status: "raw", hex: true, ref: "calibration ID" },
  { cid: 0x111f, name: "C/V CLB ID3", unit: "", status: "raw", hex: true, ref: "calibration ID" },
  // 1121–112E carry the bytes of 1101–110E (2026-12-06): published names do not apply. Where the
  // copy was seen, it gets the original's formula; 112B–112E are added after the list.
  ...[0x1121, 0x1122, 0x1123, 0x1125, 0x1129, 0x112a].map(
    (cid): CidInfo => ({ cid, name: hexCid(cid), unit: "", status: "raw", hex: true, ref: `= ${hexCid(cid - 0x20)}?` }),
  ),
  cand(0x1124, "1124", "rpm", rpm32, 0, "= 1104"),
  cand(0x1126, "1126", "rpm", rpm32, 0, "= 1106"),
  cand(0x1127, "1127", "rpm", rpm32, 0, "= 1107"),
  cand(0x1128, "1128", "rpm", (d) => (a(d) > 127 ? a(d) - 256 : a(d)) * 2, 0, "= 1108"),
  cand(0x112b, "112B", "°C", (d) => a(d) - 40, 0, "= 110B"),
  cand(0x112c, "112C", "°C", (d) => a(d) - 40, 0, "= 110C"),
  cand(0x112d, "112D", "V", (d) => a(d) * 0.02, 2, "= 110D"),
  cand(0x112e, "112E", "V", (d) => a(d) * 0.02, 2, "= 110E"),
  // Published as VEHICLE SPEED; on the FX35 it moves with the gear ratio (= 111C when steady).
  { cid: 0x113c, name: "113C", unit: "", status: "raw", hex: true, ref: "≈ 111C" },
  // b0–b3 change with the selector (2026-12-06): P 0, R b0 b3, N b0 b1, D b0–b3; names unknown.
  // The Murano CVT manual's truth table (CVT-80…82) gives exactly these patterns for PNP SW 1–4.
  sw(0x1301, "PNP switches", { 0: "PNP SW 1", 1: "PNP SW 2", 2: "PNP SW 3", 3: "PNP SW 4" }, "AT-127", [0, 1, 2, 3]),
  sw(0x1302, "ATF pressure switches", { 0: "ATF PRES SW 1", 1: "ATF PRES SW 2", 2: "ATF PRES SW 3", 3: "ATF PRES SW 4?", 4: "ATF PRES SW 5", 5: "ATF PRES SW 6" }, "AT-113…115"),
  sw(0x1303, "Manual mode", { 0: "MANU MODE SW", 1: "NON M-MODE SW", 2: "UP SW LEVER", 3: "DOWN SW LEVER", 5: "Shift down SW?" }, "AT-113…115", [0, 1, 2, 3]),
  sw(0x1304, "ASCD, brake, switches", { 0: "ASCD-CRUISE", 1: "ASCD-OD CUT", 2: "POWER SHIFT SW", 3: "BRAKE SW", 4: "HOLD SW", 5: "OD CONT SW", 6: "1 POSITION SW" }, "AT-113…115", [3]),
  sw(0x1305, "TCS, ACC signals", { 0: "TCS SIGNAL 2", 1: "TCS SIGNAL 1", 2: "TCS GR/P KEEP", 3: "ACC SIGNAL?", 4: "ACC OD CUT?", 5: "ABS SIGNAL" }, "AT-113…115"),
  sw(0x1307, "Position indicators", { 0: "P POSI IND", 1: "R POSI IND", 2: "N POSI IND", 3: "D POSI IND", 4: "4 POSI IND", 5: "3 POSI IND", 6: "2 POSI IND", 7: "1 POSI IND" }, "AT-113…115", [0, 1, 2, 3]),
  sw(0x1309, "Relays, solenoid", { 0: "ON OFF SOL", 1: "STARTER RELAY", 2: "BACK-UP LAMP", 5: "STARTER RELAY MON", 7: "ON OFF SOL MON" }, "AT-113…115", [0, 1, 2, 7]),
  { cid: 0x130a, name: "SLCTLVR POSI?", unit: "", status: "raw", switches: {}, ref: "P/N 84, R 8C, D 80, manual 83; AT-127" },
  { ...cand(0x130b, "GEAR", "", (d) => a(d) + 1, 0, "= ratio 111C"), status: "checked" },
  // Checked 2026-12-07 driving: 130D = 130B when steady, one gear ahead during a shift; 130F 0 in
  // D, 4 in manual mode; 1310 the gear chosen in manual mode (A + 1), ahead of 130B while the
  // shift runs, 0 outside manual mode.
  { ...cand(0x130d, "NEXT GR POSI", "", (d) => a(d) + 1, 0, "= 130B, ahead in a shift"), status: "checked" },
  { ...cand(0x130f, "SHIFT MODE", "", a, 0, "0 D, 4 manual"), status: "checked" },
  { ...cand(0x1310, "MANU GR POSI", "", (d) => a(d) + 1, 0, "manual mode only (130F 4)"), status: "checked" },
];
// AWD 1202–1205: zero standing, rise together with speed and part in turns (2026-12-06); TF-45 lists
// four wheel speeds in km/h. Turns give 1202 front right, 1203 front left, 1204 rear right, 1205
// rear left (the ABS order FR, FL, RR, RL too). Scale U16 / 256 km/h: matched GPS (2026-12-07).
const wheel = (cid: number, pos: string): CidInfo => ({ ...cand(cid, `Wheel speed ${pos}`, "km/h", (d) => u16(d) / 256, 1, "TF-45; = GPS"), status: "checked" });
const AWD_NAMED: CidInfo[] = [
  cand(0x1110, "ETS SOLENOID", "A", (d) => a(d) * 0.02, 2, "TF-42, TF-45"),
  wheel(0x1202, "FR"),
  wheel(0x1203, "FL"),
  wheel(0x1204, "RR"),
  wheel(0x1205, "RL"),
  // Leads from the drive of 2026-12-06, none checked: 1109 0–200 and 110D 0–255 with the pedal;
  // 110B/110C signed, about −50 with the throttle closed and +50 floored (engine torque?); 1106
  // tracks the supply; 1305 b3/b5 set during rear wheel spin, when the SLIP lamp lit.
  cand(0x1109, "1109", "%", (d) => a(d) / 2, 0, "0–200 with the pedal"),
  cand(0x110d, "110D", "%", (d) => (a(d) * 100) / 255, 0, "0–255 with the pedal"),
  cand(0x110b, "110B", "", (d) => (a(d) > 127 ? a(d) - 256 : a(d)), 0, "signed"),
  cand(0x110c, "110C", "", (d) => (a(d) > 127 ? a(d) - 256 : a(d)), 0, "signed"),
  cand(0x1106, "1106", "V", (d) => a(d) / 8, 1, "tracks the supply"),
  // TF-29/31: the AWD ECU receives "ABS operation" and "VDC operation" over CAN (not TCS).
  sw(0x1305, "ABS/VDC signals?", { 3: "ABS/VDC signal 1?", 5: "ABS/VDC signal 2?" }, "TF-29, TF-31"),
  // b4 drops while braking (2026-12-06), 1 otherwise.
  // b5 0 engine stopped, 1 running, as TF-42 describes ETS ACTUATOR (relay).
  sw(0x1301, "Brake, ETS relay?", { 4: "not braking?", 5: "ETS ACTUATOR?" }, "TF-42, TF-45"),
  // b2 with the engine stopped, b3 running (2026-12-05); TF-45 lists ENG SPEED SIG RUN/STOP.
  sw(0x1302, "Engine signal?", { 2: "ENG STOP?", 3: "ENG RUN?" }, "TF-45", [2, 3]),
];
// C-18 (ABS, standing only): candidates from a commercial scanner's profile for a Nissan K-line ABS
// at 28 and the BRC-36…46 Data Monitor items (research of 2026-12-08); none checked on the FX35.
const s16 = (d: number[]) => {
  const u = u16(d);
  return u > 0x7fff ? u - 0x10000 : u;
};
const absCand = (cid: number, name: string, unit: string, decode: (d: number[]) => number, digits = 0, ref = "BRC-36…38"): CidInfo =>
  cand(cid, name, unit, decode, digits, ref);
const ABS_NAMED: CidInfo[] = [
  absCand(0x1102, "FR LH SENSOR", "km/h", a, 0, "BRC-36; 0 standing"),
  absCand(0x1103, "FR RH SENSOR", "km/h", a, 0, "BRC-36; 0 standing"),
  absCand(0x1104, "RR LH SENSOR", "km/h", a, 0, "BRC-36; 0 standing"),
  absCand(0x1105, "RR RH SENSOR", "km/h", a, 0, "BRC-36; 0 standing"),
  absCand(0x1115, "ACCEL POS SIG", "%", (d) => a(d) * 0.5, 1, "BRC-36: 0 released, 0–100"),
  absCand(0x1117, "SIDE G-SENSOR", "m/s²", (d) => s8(d) * 0.19, 1, "BRC-36: ≈ 0 standing"),
  absCand(0x1118, "BATTERY VOLT", "V", (d) => a(d) * 0.078, 1, "BRC-36: 10–16"),
  absCand(0x111a, "DECEL G-SEN", "g", (d) => a(d) * 0.01 - 1.28, 2, "BRC-37: ≈ 0 standing"),
  absCand(0x1201, "1201", "rpm", (d) => u16(d) * 6.25, 0, "engine speed?"),
  absCand(0x1202, "ENGINE SPEED", "rpm", (d) => u16(d) * 3.125, 0, "BRC-36: = tachometer"),
  absCand(0x1208, "STR ANGLE SIG", "°", (d) => s16(d) * 0.1, 1, "BRC-36: ≈ 0 straight, ±756"),
  absCand(0x1209, "PRESS SENSOR", "", (d) => s16(d) * 0.3255, 1, "BRC-36: ≈ 0 released; unit?"),
  absCand(0x120c, "FR RH wheel", "rpm", (d) => (u16(d) * 1365) / 32768, 0, "wheel rpm?"),
  absCand(0x120d, "FR LH wheel", "rpm", (d) => (u16(d) * 1365) / 32768, 0, "wheel rpm?"),
  absCand(0x120e, "RR RH wheel", "rpm", (d) => (u16(d) * 1365) / 32768, 0, "wheel rpm?"),
  absCand(0x120f, "RR LH wheel", "rpm", (d) => (u16(d) * 1365) / 32768, 0, "wheel rpm?"),
  absCand(0x1210, "YAW RATE SEN", "°/s", (d) => s16(d) * 0.2715, 1, "BRC-36: ≈ 0 standing"),
  absCand(0x1307, "GEAR", "", (d) => (a(d) & 7) + 1, 0, "BRC-36: 1–5"),
  sw(0x1301, "Front valves", { 0: "FR RH IN SOL", 1: "FR RH OUT SOL", 2: "FR LH IN SOL", 3: "FR LH OUT SOL" }, "BRC-37"),
  sw(0x1302, "Rear valves", { 0: "RR RH IN SOL", 1: "RR RH OUT SOL", 2: "RR LH IN SOL", 3: "RR LH OUT SOL" }, "BRC-37"),
  sw(0x1303, "Lamps, relays, switches", { 0: "WARN LAMP?", 1: "STOP LAMP SW", 2: "ABS WARN LAMP", 3: "MOTOR RELAY", 4: "ACTUATOR RLY", 5: "OFF LAMP", 6: "OFF SW", 7: "SLIP / EBD LAMP?" }, "BRC-36…38"),
  sw(0x1305, "Engine requests", { 0: "torque up?", 1: "torque down?", 2: "hold gear?", 4: "torque down off?", 5: "recovery?" }, "BRC-38"),
  sw(0x1306, "Systems: operation, failure", { 0: "EBD SIGNAL", 1: "ABS SIGNAL", 2: "TCS SIGNAL", 3: "VDC SIGNAL", 4: "EBD FAIL SIG", 5: "ABS FAIL SIG", 6: "TCS FAIL SIG", 7: "VDC FAIL SIG" }, "BRC-38"),
  sw(0x1308, "Lever", { 0: "N", 1: "P", 6: "R" }, "BRC-36"),
  sw(0x1309, "Cranking", { 7: "CRANKING SIG" }, "BRC-38"),
  sw(0x130d, "Fluid level, parking brake", { 1: "FLUID LEV SW", 2: "parking brake?" }, "BRC-38"),
  sw(0x130f, "SLCT LVR POSI", { 0: "P", 1: "R", 2: "N", 3: "D", 4: "4", 5: "3", 6: "2", 7: "1" }, "BRC-36"),
  sw(0x1310, "AWD", { 2: "mode bit 1?", 3: "mode bit 2?", 7: "4WD FAIL REQ" }, "BRC-38"),
  sw(0x1312, "VDC valves", { 0: "CV1", 1: "CV2", 2: "SV1", 3: "SV2" }, "BRC-37"),
  sw(0x1313, "Drivetrain", { 2: "2WD/4WD" }, "BRC-38"),
];
const ABS_CIDS = [
  0x1101, ...range(0x1102, 0x1105), 0x1115, 0x1117, 0x1118, 0x111a, 0x1201, 0x1202, 0x1208, 0x1209, ...range(0x120b, 0x1210),
  0x1301, 0x1302, 0x1303, ...range(0x1305, 0x130a), 0x130d, 0x130f, 0x1310, 0x1312, 0x1313,
];
const TCM_CIDS = [
  ...range(0x1101, 0x111f), ...range(0x1121, 0x112e), 0x113b, 0x113c, ...range(0x1201, 0x1207), ...range(0x122f, 0x123a),
  ...range(0x1301, 0x130b), 0x130d, ...range(0x130f, 0x1311), 0x1321, 0x1322,
];
const AWD_CIDS = [0x1101, 0x1106, 0x1109, ...range(0x110b, 0x1110), ...range(0x1201, 0x1209), ...range(0x1301, 0x1306)];
const withNames = (cids: number[], named: CidInfo[]) => cids.map((c) => named.find((n) => n.cid === c) ?? unitRaw(c));
export const UNIT_CIDS: Record<Unit, CidInfo[]> = {
  ecm: LIVE_CIDS,
  tcm: withNames(TCM_CIDS, TCM_NAMED),
  awd: withNames(AWD_CIDS, AWD_NAMED),
  abs: withNames(ABS_CIDS, ABS_NAMED),
};
/// Sets for the other units: everything, a few groups, or one page at a time (faster updates).
export function unitPresets(u: Exclude<Unit, "ecm">): { id: string; cids: number[] }[] {
  const all = UNIT_CIDS[u].map((c) => c.cid);
  const groups =
    u === "tcm"
      ? [
          { id: "tcmTemp", cids: [0x110b, 0x110c, 0x110d, 0x110e, 0x110f, 0x112b, 0x112c, 0x112d, 0x112e] },
          { id: "tcmSpeed", cids: [0x1101, 0x1102, 0x1103, 0x1104, 0x1105, 0x1106, 0x1107, 0x1108, 0x111c, 0x1124, 0x113c, 0x130b] },
          { id: "tcmSol", cids: range(0x1110, 0x111b) },
          { id: "tcmHealth", cids: [0x1101, 0x1104, 0x1107, 0x111c, 0x130b, 0x1110, 0x110b] },
          { id: "tcmLockup", cids: [0x1101, 0x1104, 0x1107, 0x1108, 0x1110, 0x1116, 0x130b] },
          { id: "tcmLever", cids: [0x1303, 0x1304, 0x1307, 0x1309, 0x130a, 0x130b, 0x130d, 0x130f, 0x1310] },
        ]
      : u === "abs"
        ? [
            { id: "absStanding", cids: [0x1208, 0x1209, 0x1303, 0x1115, 0x1118, 0x1202, 0x130f, 0x1307, 0x1306, 0x1102, 0x1103, 0x1104, 0x1105] },
          ]
        : [];
  return [
    { id: "all", cids: all },
    ...groups,
    ...[0x11, 0x12, 0x13].map((p) => ({ id: `${p.toString(16)}xx`, cids: all.filter((c) => c >> 8 === p) })),
  ];
}
