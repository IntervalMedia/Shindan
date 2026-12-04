// On-board tests of the 2003 Infiniti FX35 (VQ35DE) engine ECU, as the service manual lists them:
// section EC, "Test value and Test limit" (Mode 6 of SAE J1979), table on page EC-80. TID and CID identify
// a test; bit 7 of the CID means the limit is a minimum. The units are the manual's; it gives no
// scaling for the K-line values, so the program shows them as the ECU sends them.

export type TestItem =
  | "cat1"
  | "cat2"
  | "evapSmall"
  | "evapPurge"
  | "evapVerySmall"
  | "o2s1b1"
  | "o2s1b2"
  | "o2s2b1"
  | "o2s2b2"
  | "htr1b1"
  | "htr1b2"
  | "htr2b1"
  | "htr2b2";

export interface ManualTest {
  tid: number;
  cid: number;
  dtc: string;
  item: TestItem;
  /// "" where the manual shows "—".
  unit: string;
}

const row = (tid: number, cid: number, dtc: string, item: TestItem, unit = ""): ManualTest => ({ tid, cid, dtc, item, unit });

/// EC-80.
export const FX35_2003_TESTS: ManualTest[] = [
  row(0x01, 0x01, "P0420", "cat1"),
  row(0x02, 0x81, "P0420", "cat1"),
  row(0x03, 0x02, "P0430", "cat2"),
  row(0x04, 0x82, "P0430", "cat2"),
  row(0x05, 0x03, "P0442", "evapSmall"),
  row(0x06, 0x83, "P0441", "evapPurge", "mV"),
  row(0x07, 0x03, "P0456", "evapVerySmall"),
  row(0x09, 0x04, "P0133", "o2s1b1", "ms"),
  row(0x0a, 0x84, "P1143", "o2s1b1", "mV"),
  row(0x0b, 0x04, "P1144", "o2s1b1", "mV"),
  row(0x0c, 0x04, "P0132", "o2s1b1", "mV"),
  row(0x0d, 0x04, "P0134", "o2s1b1", "s"),
  row(0x11, 0x05, "P0153", "o2s1b2", "ms"),
  row(0x12, 0x85, "P1163", "o2s1b2", "mV"),
  row(0x13, 0x05, "P1164", "o2s1b2", "mV"),
  row(0x14, 0x05, "P0152", "o2s1b2", "mV"),
  row(0x15, 0x05, "P0154", "o2s1b2", "s"),
  row(0x19, 0x86, "P0139", "o2s2b1", "mV/500ms"),
  row(0x1a, 0x86, "P1147", "o2s2b1", "mV"),
  row(0x1b, 0x06, "P1146", "o2s2b1", "mV"),
  row(0x1c, 0x06, "P0138", "o2s2b1", "mV"),
  row(0x21, 0x87, "P0159", "o2s2b2", "mV/500ms"),
  row(0x22, 0x87, "P1167", "o2s2b2", "mV"),
  row(0x23, 0x07, "P1166", "o2s2b2", "mV"),
  row(0x24, 0x07, "P0158", "o2s2b2", "mV"),
  row(0x29, 0x08, "P0032", "htr1b1", "mV"),
  row(0x2a, 0x88, "P0031", "htr1b1", "mV"),
  row(0x2b, 0x09, "P0052", "htr1b2", "mV"),
  row(0x2c, 0x89, "P0051", "htr1b2", "mV"),
  row(0x2d, 0x0a, "P0038", "htr2b1", "mV"),
  row(0x2e, 0x8a, "P0037", "htr2b1", "mV"),
  row(0x2f, 0x0b, "P0058", "htr2b2", "mV"),
  row(0x30, 0x8b, "P0057", "htr2b2", "mV"),
];

export function manualTest(tid: number, cid: number): ManualTest | undefined {
  return FX35_2003_TESTS.find((m) => m.tid === tid && m.cid === cid);
}
