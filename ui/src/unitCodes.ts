// Fault-code names of the transmission, ABS/VDC and AWD ECUs of the 2003 FX35, for C-16 (A3). From
// the factory manual's self-diagnosis lists: AT-5…6 and AT-110…113 (TCM, with the page of each
// procedure), BRC-41…43 (ABS), TF-44 with the 2004 numbering of TF-22 (AWD). Short own wording.
import type { Lang } from "./i18n";

type Entry = { page: string; ru: string; en: string; ja: string };
const e = (page: string, ru: string, en: string, ja: string): Entry => ({ page, ru, en, ja });

const CAN = (page: string) => e(page, "Связь по шине CAN", "CAN communication", "CAN通信");

const sol = (page: string, what: [string, string, string], kind: "e" | "f") =>
  kind === "e"
    ? e(page, `Соленоид ${what[0]}: электрическая цепь`, `${what[1]} solenoid: circuit`, `${what[2]}ソレノイド：回路`)
    : e(page, `Соленоид ${what[0]}: работа`, `${what[1]} solenoid: function`, `${what[2]}ソレノイド：機能`);
const IC: [string, string, string] = ["входной муфты", "Input clutch", "インプットクラッチ"];
const FRB: [string, string, string] = ["переднего тормоза", "Front brake", "フロントブレーキ"];
const DC: [string, string, string] = ["прямой муфты", "Direct clutch", "ダイレクトクラッチ"];
const HLR: [string, string, string] = ["муфты High/Low/R", "High/low reverse clutch", "ハイ・ローリバースクラッチ"];
const LCB: [string, string, string] = ["тормоза Low coast", "Low coast brake", "ローコーストブレーキ"];
const pres = (page: string, n: number) => e(page, `Реле давления ATF ${n}`, `ATF pressure switch ${n}`, `ATF圧力スイッチ${n}`);

const TCM: Record<string, Entry> = {
  U1000: CAN("AT-122"),
  P0615: e("AT-124", "Реле стартера: цепь", "Starter relay circuit", "スターターリレー回路"),
  P0705: e("AT-127", "Датчик P/N (положения селектора)", "Park/neutral position switch", "PNPスイッチ"),
  P0720: e("AT-129", "Датчик скорости выходного вала", "Output speed (vehicle speed) sensor", "出力軸回転センサー"),
  P0725: e("AT-131", "Сигнал оборотов двигателя", "Engine speed signal", "エンジン回転信号"),
  P0740: e("AT-133", "Соленоид блокировки ГТ: цепь", "Lock-up solenoid circuit", "ロックアップソレノイド回路"),
  P0744: e("AT-135", "Блокировка ГТ: работа", "Lock-up function", "ロックアップ機能"),
  P0745: e("AT-137", "Соленоид давления в магистрали", "Line pressure solenoid", "ライン圧ソレノイド"),
  P1701: e("AT-139", "Питание блока коробки прерывалось (бывает после снятия клеммы)", "TCM power supply was interrupted (can follow a battery disconnect)", "TCM電源の遮断（バッテリー脱着後に出ることあり）"),
  P1702: e("AT-142", "Блок коробки: ОЗУ", "TCM RAM", "TCM RAM"),
  P1703: e("AT-143", "Блок коробки: ПЗУ", "TCM ROM", "TCM ROM"),
  P1704: e("AT-144", "Блок коробки: EEPROM", "TCM EEPROM", "TCM EEPROM"),
  P1705: e("AT-145", "Сигнал педали газа от блока двигателя", "Accelerator signal from the ECM", "ECMからのアクセル信号"),
  P1710: e("AT-147", "Датчик температуры ATF: цепь", "ATF temperature sensor circuit", "ATF温度センサー回路"),
  P1716: e("AT-149", "Датчик оборотов турбины", "Turbine speed sensor", "タービン回転センサー"),
  P1721: e("AT-151", "Сигнал скорости от щитка", "Vehicle speed signal from the meter", "メーターからの車速信号"),
  P1730: e("AT-153", "Блокировка передач (interlock)", "Interlock", "インターロック"),
  P1731: e("AT-156", "Торможение двигателем на 1-й передаче", "1st gear engine braking", "1速エンジンブレーキ"),
  P1752: sol("AT-158", IC, "e"),
  P1754: sol("AT-160", IC, "f"),
  P1757: sol("AT-162", FRB, "e"),
  P1759: sol("AT-164", FRB, "f"),
  P1762: sol("AT-166", DC, "e"),
  P1764: sol("AT-168", DC, "f"),
  P1767: sol("AT-170", HLR, "e"),
  P1769: sol("AT-172", HLR, "f"),
  P1772: sol("AT-174", LCB, "e"),
  P1774: sol("AT-176", LCB, "f"),
  P1815: e("AT-178", "Кнопка ручного режима", "Manual mode switch", "マニュアルモードスイッチ"),
  P1841: pres("AT-181", 1),
  P1843: pres("AT-183", 3),
  P1845: pres("AT-185", 5),
  P1846: pres("AT-187", 6),
};

type Wheel = [string, string, string];
const FL: Wheel = ["переднего левого", "front left", "左前"];
const FR: Wheel = ["переднего правого", "front right", "右前"];
const RL: Wheel = ["заднего левого", "rear left", "左後"];
const RR: Wheel = ["заднего правого", "rear right", "右後"];
const sensor1 = (w: Wheel) =>
  e("BRC-41", `Датчик скорости ${w[0]} колеса: цепь или питание`, `Wheel sensor, ${w[1]}: circuit or supply`, `車輪速センサー${w[2]}：回路または電源`);
const sensor2 = (w: Wheel) =>
  e("BRC-41", `Датчик скорости ${w[0]} колеса: сигнал`, `Wheel sensor, ${w[1]}: signal`, `車輪速センサー${w[2]}：信号`);
const valve = (w: Wheel, inlet: boolean) =>
  e(
    "BRC-42",
    `${inlet ? "Впускной" : "Выпускной"} клапан ${w[0]} колеса: цепь`,
    `${inlet ? "Inlet" : "Outlet"} valve, ${w[1]}: circuit`,
    `${w[2]}${inlet ? "インレット" : "アウトレット"}バルブ：回路`,
  );
const engine = (n: number, ru: string, en: string, ja: string) =>
  e("BRC-43", `Сигнал от блока двигателя ${n}: ${ru}`, `Engine signal ${n}: ${en}`, `エンジン信号${n}：${ja}`);

const ABS: Record<string, Entry> = {
  C1101: sensor1(RR),
  C1102: sensor1(RL),
  C1103: sensor1(FR),
  C1104: sensor1(FL),
  C1105: sensor2(RR),
  C1106: sensor2(RL),
  C1107: sensor2(FR),
  C1108: sensor2(FL),
  C1109: e("BRC-42", "Низкое напряжение питания блока", "Supply voltage too low", "電源電圧低下"),
  C1110: e("BRC-42", "Блок ABS: внутренняя неисправность", "ABS control unit failure", "ABSコントロールユニット故障"),
  C1111: e("BRC-42", "Мотор насоса ABS или его реле", "ABS pump motor or its relay", "ABSポンプモーターまたはリレー"),
  C1113: e("BRC-43", "Датчик продольного ускорения", "Longitudinal G sensor", "前後Gセンサー"),
  C1115: e("BRC-42", "Неверный сигнал датчика скорости колеса", "Abnormal wheel sensor signal", "車輪速センサー信号異常"),
  C1116: e("BRC-41", "Выключатель стоп-сигнала", "Stop lamp switch", "ストップランプスイッチ"),
  C1120: valve(FL, true),
  C1121: valve(FL, false),
  C1122: valve(FR, true),
  C1123: valve(FR, false),
  C1124: valve(RL, true),
  C1125: valve(RL, false),
  C1126: valve(RR, true),
  C1127: valve(RR, false),
  C1130: engine(1, "отсечка топлива", "fuel cut", "燃料カット"),
  C1131: engine(2, "электронный дроссель", "electronic throttle", "電子スロットル"),
  C1132: engine(3, "связь CAN", "CAN communication", "CAN通信"),
  C1133: engine(4, "снижение момента", "torque reduction", "トルクダウン"),
  C1136: engine(6, "управление двигателем", "engine control", "エンジン制御"),
  C1140: e("BRC-43", "Реле исполнительного механизма ABS", "ABS actuator relay", "ABSアクチュエーターリレー"),
  C1142: e("BRC-41", "Датчик давления тормозов", "Brake pressure sensor", "ブレーキ圧センサー"),
  C1143: e("BRC-41", "Датчик угла поворота руля или сбит ноль", "Steering angle sensor or its neutral", "舵角センサーまたは中立位置"),
  C1144: e("BRC-42", "Не выполнена калибровка нуля руля", "Steering angle neutral not set", "舵角中立位置未学習"),
  C1145: e("BRC-41", "Датчик рыскания", "Yaw rate sensor", "ヨーレートセンサー"),
  C1146: e("BRC-42", "Датчик поперечного ускорения", "Side G sensor", "横Gセンサー"),
  C1155: e("BRC-43", "Датчик уровня тормозной жидкости", "Brake fluid level switch", "ブレーキ液面スイッチ"),
  C1156: e("BRC-42", "Датчик угла руля: связь CAN", "Steering angle sensor: CAN communication", "舵角センサー：CAN通信"),
  C1160: e("BRC-43", "Не выполнена калибровка нуля датчика ускорения", "Decel G sensor neutral not set", "減速Gセンサー中立未学習"),
  C1164: e("BRC-42", "Клапан CV1: цепь", "Cut valve 1 circuit", "カットバルブ1回路"),
  C1165: e("BRC-42", "Клапан CV2: цепь", "Cut valve 2 circuit", "カットバルブ2回路"),
  C1166: e("BRC-42", "Клапан SV1: цепь", "Suction valve 1 circuit", "サクションバルブ1回路"),
  C1167: e("BRC-42", "Клапан SV2: цепь", "Suction valve 2 circuit", "サクションバルブ2回路"),
  C1170: e("BRC-43", "Кодировка варианта автомобиля", "Vehicle variant coding", "車両仕様コーディング"),
  U1000: CAN("BRC-43"),
};

// The 2003 manual names these without numbers; the numbers are the 2004 manual's (TF-22).
const AWD: Record<string, Entry> = {
  C1201: e("TF-48", "Блок полного привода: внутренняя неисправность", "AWD control unit failure", "AWDコントロールユニット故障"),
  C1203: e("TF-48", "Неверные данные о скорости колёс от ABS", "Abnormal wheel speed data from the ABS", "ABSからの車輪速データ異常"),
  C1204: e("TF-50", "Соленоид муфты полного привода", "AWD coupling solenoid", "AWDカップリングソレノイド"),
  C1205: e("TF-48", "Реле привода муфты", "AWD actuator relay", "AWDアクチュエーターリレー"),
  U1000: CAN("TF-52"),
};

const BY_UNIT: Record<string, Record<string, Entry>> = { tcm: TCM, abs: ABS, awd: AWD };

/// Name and manual page of a code of one of the other units; `null` when the manual lists none.
export function unitCodeTitle(unit: string, code: string, lang: Lang): { title: string; page: string } | null {
  const x = BY_UNIT[unit]?.[code];
  return x ? { title: x[lang], page: x.page } : null;
}
