// Titles of generic (SAE) fault codes, in three languages. Source: SAE J2012 code titles (the same
// titles every generic OBD-II scanner shows). Manufacturer codes (P1xxx and others) have no generic
// title: their meaning is in the service manual of the car. What a generic code means on a given
// engine, and what to check, also comes from that manual (added after checking it).

import type { Lang } from "./i18n";

type Title = Record<Lang, string>;

const T: Record<string, Title> = {};

function add(code: string, en: string, ru: string, ja: string) {
  T[code] = { en, ru, ja };
}

// Camshaft timing (variable valve timing).
for (const bank of [1, 2]) {
  add(`P00${bank}0`, `"A" camshaft position actuator circuit (bank ${bank})`, `Цепь привода фазовращателя распредвала «A» (ряд ${bank})`, `カムシャフト位置アクチュエータ"A"回路 (バンク${bank})`);
  add(`P00${bank}1`, `"A" camshaft position: timing over-advanced or system performance (bank ${bank})`, `Распредвал «A»: фаза слишком ранняя или неисправность системы (ряд ${bank})`, `カムシャフト位置"A" タイミング過進角または作動不良 (バンク${bank})`);
}

add("P0100", "Mass or volume air flow circuit", "Цепь датчика расхода воздуха (ДМРВ)", "エアフローセンサー回路");
add("P0101", "Mass or volume air flow circuit range/performance", "Датчик расхода воздуха: выход за диапазон / неверная работа", "エアフローセンサー回路 範囲/性能");
add("P0102", "Mass or volume air flow circuit low input", "Датчик расхода воздуха: низкий сигнал", "エアフローセンサー回路 低入力");
add("P0103", "Mass or volume air flow circuit high input", "Датчик расхода воздуха: высокий сигнал", "エアフローセンサー回路 高入力");
add("P0110", "Intake air temperature sensor circuit", "Цепь датчика температуры впускного воздуха", "吸気温センサー回路");
add("P0112", "Intake air temperature sensor circuit low input", "Датчик температуры впускного воздуха: низкий сигнал", "吸気温センサー回路 低入力");
add("P0113", "Intake air temperature sensor circuit high input", "Датчик температуры впускного воздуха: высокий сигнал", "吸気温センサー回路 高入力");
add("P0115", "Engine coolant temperature circuit", "Цепь датчика температуры ОЖ", "冷却水温センサー回路");
add("P0116", "Engine coolant temperature circuit range/performance", "Датчик температуры ОЖ: выход за диапазон / неверная работа", "冷却水温センサー回路 範囲/性能");
add("P0117", "Engine coolant temperature circuit low input", "Датчик температуры ОЖ: низкий сигнал", "冷却水温センサー回路 低入力");
add("P0118", "Engine coolant temperature circuit high input", "Датчик температуры ОЖ: высокий сигнал", "冷却水温センサー回路 高入力");
add("P0120", "Throttle/pedal position sensor/switch \"A\" circuit", "Цепь датчика положения дросселя/педали «A»", "スロットル/ペダル位置センサー\"A\"回路");
add("P0121", "Throttle/pedal position sensor/switch \"A\" circuit range/performance", "Датчик положения дросселя/педали «A»: выход за диапазон / неверная работа", "スロットル/ペダル位置センサー\"A\"回路 範囲/性能");
add("P0122", "Throttle/pedal position sensor/switch \"A\" circuit low input", "Датчик положения дросселя/педали «A»: низкий сигнал", "スロットル/ペダル位置センサー\"A\"回路 低入力");
add("P0123", "Throttle/pedal position sensor/switch \"A\" circuit high input", "Датчик положения дросселя/педали «A»: высокий сигнал", "スロットル/ペダル位置センサー\"A\"回路 高入力");
add("P0125", "Insufficient coolant temperature for closed loop fuel control", "Недостаточная температура ОЖ для работы по лямбда-зонду", "フィードバック制御に必要な冷却水温に達しない");
add("P0127", "Intake air temperature too high", "Слишком высокая температура впускного воздуха", "吸気温度過高");
add("P0128", "Coolant thermostat (coolant temperature below thermostat regulating temperature)", "Термостат: температура ОЖ ниже рабочей", "サーモスタット (冷却水温が規定温度に達しない)");

// O2 sensors.
const o2 = (bank: number, sensor: number, base: number) => {
  const at = { en: `bank ${bank} sensor ${sensor}`, ru: `ряд ${bank}, датчик ${sensor}`, ja: `バンク${bank} センサー${sensor}` };
  const c = (k: number) => `P0${(base + k).toString().padStart(3, "0")}`;
  if (sensor === 1) {
    add(c(0), `O2 sensor circuit (${at.en})`, `Цепь лямбда-зонда (${at.ru})`, `O2センサー回路 (${at.ja})`);
    add(c(1), `O2 sensor circuit low voltage (${at.en})`, `Лямбда-зонд: низкое напряжение (${at.ru})`, `O2センサー回路 低電圧 (${at.ja})`);
    add(c(2), `O2 sensor circuit high voltage (${at.en})`, `Лямбда-зонд: высокое напряжение (${at.ru})`, `O2センサー回路 高電圧 (${at.ja})`);
    add(c(3), `O2 sensor circuit slow response (${at.en})`, `Лямбда-зонд: медленный отклик (${at.ru})`, `O2センサー回路 応答遅れ (${at.ja})`);
    add(c(4), `O2 sensor circuit no activity detected (${at.en})`, `Лямбда-зонд: нет активности (${at.ru})`, `O2センサー回路 無反応 (${at.ja})`);
    add(c(5), `O2 sensor heater circuit (${at.en})`, `Цепь подогрева лямбда-зонда (${at.ru})`, `O2センサーヒーター回路 (${at.ja})`);
  } else {
    add(c(6), `O2 sensor circuit (${at.en})`, `Цепь лямбда-зонда (${at.ru})`, `O2センサー回路 (${at.ja})`);
    add(c(7), `O2 sensor circuit low voltage (${at.en})`, `Лямбда-зонд: низкое напряжение (${at.ru})`, `O2センサー回路 低電圧 (${at.ja})`);
    add(c(8), `O2 sensor circuit high voltage (${at.en})`, `Лямбда-зонд: высокое напряжение (${at.ru})`, `O2センサー回路 高電圧 (${at.ja})`);
    add(c(9), `O2 sensor circuit slow response (${at.en})`, `Лямбда-зонд: медленный отклик (${at.ru})`, `O2センサー回路 応答遅れ (${at.ja})`);
    add(c(11), `O2 sensor heater circuit (${at.en})`, `Цепь подогрева лямбда-зонда (${at.ru})`, `O2センサーヒーター回路 (${at.ja})`);
  }
};
o2(1, 1, 130);
o2(1, 2, 130);
o2(2, 1, 150);
o2(2, 2, 150);

for (const [code, bank, lean] of [["P0171", 1, true], ["P0172", 1, false], ["P0174", 2, true], ["P0175", 2, false]] as const) {
  add(
    code,
    `System too ${lean ? "lean" : "rich"} (bank ${bank})`,
    `Слишком ${lean ? "бедная" : "богатая"} смесь (ряд ${bank})`,
    `空燃比 ${lean ? "リーン" : "リッチ"}過ぎ (バンク${bank})`,
  );
}

add("P0300", "Random/multiple cylinder misfire detected", "Пропуски воспламенения в нескольких/случайных цилиндрах", "ランダム/複数気筒失火検出");
for (let n = 1; n <= 6; n++) {
  add(`P030${n}`, `Cylinder ${n} misfire detected`, `Пропуски воспламенения в цилиндре ${n}`, `${n}番気筒失火検出`);
}
add("P0325", "Knock sensor 1 circuit (bank 1 or single sensor)", "Цепь датчика детонации 1 (ряд 1 или единственный датчик)", "ノックセンサー1回路 (バンク1または単一センサー)");
add("P0327", "Knock sensor 1 circuit low input (bank 1 or single sensor)", "Датчик детонации 1: низкий сигнал", "ノックセンサー1回路 低入力");
add("P0328", "Knock sensor 1 circuit high input (bank 1 or single sensor)", "Датчик детонации 1: высокий сигнал", "ノックセンサー1回路 高入力");
add("P0330", "Knock sensor 2 circuit (bank 2)", "Цепь датчика детонации 2 (ряд 2)", "ノックセンサー2回路 (バンク2)");
add("P0335", "Crankshaft position sensor \"A\" circuit", "Цепь датчика положения коленвала «A»", "クランク角センサー\"A\"回路");
add("P0340", "Camshaft position sensor \"A\" circuit (bank 1 or single sensor)", "Цепь датчика положения распредвала «A» (ряд 1 или единственный)", "カム角センサー\"A\"回路 (バンク1または単一センサー)");
add("P0345", "Camshaft position sensor \"A\" circuit (bank 2)", "Цепь датчика положения распредвала «A» (ряд 2)", "カム角センサー\"A\"回路 (バンク2)");

add("P0420", "Catalyst system efficiency below threshold (bank 1)", "Эффективность катализатора ниже порога (ряд 1)", "触媒効率低下 (バンク1)");
add("P0430", "Catalyst system efficiency below threshold (bank 2)", "Эффективность катализатора ниже порога (ряд 2)", "触媒効率低下 (バンク2)");

// EVAP.
add("P0440", "Evaporative emission system", "Система улавливания паров топлива (EVAP)", "エバポシステム (EVAP)");
add("P0441", "Evaporative emission system incorrect purge flow", "EVAP: неверный поток продувки", "エバポシステム パージ流量異常");
add("P0442", "Evaporative emission system leak detected (small leak)", "EVAP: обнаружена утечка (малая)", "エバポシステム リーク検出 (小リーク)");
add("P0443", "Evaporative emission system purge control valve circuit", "EVAP: цепь клапана продувки адсорбера", "エバポシステム パージコントロールバルブ回路");
add("P0444", "Evaporative emission system purge control valve circuit open", "EVAP: обрыв цепи клапана продувки", "エバポシステム パージコントロールバルブ回路 断線");
add("P0445", "Evaporative emission system purge control valve circuit shorted", "EVAP: замыкание цепи клапана продувки", "エバポシステム パージコントロールバルブ回路 短絡");
add("P0446", "Evaporative emission system vent control circuit", "EVAP: цепь клапана вентиляции адсорбера", "エバポシステム ベントコントロール回路");
add("P0447", "Evaporative emission system vent control circuit open", "EVAP: обрыв цепи клапана вентиляции", "エバポシステム ベントコントロール回路 断線");
add("P0448", "Evaporative emission system vent control circuit shorted", "EVAP: замыкание цепи клапана вентиляции", "エバポシステム ベントコントロール回路 短絡");
add("P0450", "Evaporative emission system pressure sensor/switch", "EVAP: датчик давления", "エバポシステム 圧力センサー");
add("P0451", "Evaporative emission system pressure sensor/switch range/performance", "EVAP: датчик давления — выход за диапазон / неверная работа", "エバポシステム 圧力センサー 範囲/性能");
add("P0452", "Evaporative emission system pressure sensor/switch low", "EVAP: датчик давления — низкий сигнал", "エバポシステム 圧力センサー 低入力");
add("P0453", "Evaporative emission system pressure sensor/switch high", "EVAP: датчик давления — высокий сигнал", "エバポシステム 圧力センサー 高入力");
add("P0455", "Evaporative emission system leak detected (large leak)", "EVAP: обнаружена утечка (большая)", "エバポシステム リーク検出 (大リーク)");
add("P0456", "Evaporative emission system leak detected (very small leak)", "EVAP: обнаружена утечка (очень малая)", "エバポシステム リーク検出 (微小リーク)");
add("P0457", "Evaporative emission system leak detected (fuel cap loose/off)", "EVAP: утечка — крышка бака не закрыта", "エバポシステム リーク検出 (給油キャップ緩み/外れ)");
add("P0460", "Fuel level sensor \"A\" circuit", "Цепь датчика уровня топлива «A»", "燃料レベルセンサー\"A\"回路");
add("P0461", "Fuel level sensor \"A\" circuit range/performance", "Датчик уровня топлива «A»: выход за диапазон / неверная работа", "燃料レベルセンサー\"A\"回路 範囲/性能");

add("P0500", "Vehicle speed sensor \"A\"", "Датчик скорости автомобиля «A»", "車速センサー\"A\"");
add("P0505", "Idle air control system", "Система управления холостым ходом", "アイドル制御システム");
add("P0506", "Idle air control system RPM lower than expected", "Обороты ХХ ниже ожидаемых", "アイドル回転数 低すぎ");
add("P0507", "Idle air control system RPM higher than expected", "Обороты ХХ выше ожидаемых", "アイドル回転数 高すぎ");
add("P0550", "Power steering pressure sensor/switch circuit", "Цепь датчика давления ГУР", "パワステ圧力センサー/スイッチ回路");
add("P0600", "Serial communication link", "Линия последовательной связи", "シリアル通信リンク");
add("P0605", "Internal control module read only memory (ROM) error", "Ошибка ПЗУ блока управления", "コントロールモジュール内部ROMエラー");

add("P0700", "Transmission control system (MIL request)", "Система управления КПП (запрос лампы)", "トランスミッション制御システム (MIL要求)");
add("P0705", "Transmission range sensor \"A\" circuit (PRNDL input)", "Цепь датчика положения селектора КПП", "トランスミッションレンジセンサー\"A\"回路");
add("P0710", "Transmission fluid temperature sensor \"A\" circuit", "Цепь датчика температуры масла КПП «A»", "ATF温度センサー\"A\"回路");
add("P0720", "Output speed sensor circuit", "Цепь датчика скорости выходного вала", "出力軸回転センサー回路");
add("P0725", "Engine speed input circuit", "Цепь сигнала оборотов двигателя (для КПП)", "エンジン回転入力回路");
for (let n = 1; n <= 5; n++) {
  add(`P073${n}`, `Gear ${n} incorrect ratio`, `Неверное передаточное отношение на ${n}-й передаче`, `${n}速 ギア比異常`);
}
add("P0740", "Torque converter clutch circuit", "Цепь муфты блокировки гидротрансформатора", "トルコンロックアップクラッチ回路");
add("P0745", "Pressure control solenoid \"A\"", "Соленоид регулирования давления «A»", "圧力制御ソレノイド\"A\"");

/// Groups of generic powertrain codes (SAE J2012), for codes without their own title here.
function group(code: string): Title | null {
  if (code[0] !== "P") return null;
  const d = code.slice(1, 3);
  if (d === "00" || d === "01" || d === "02")
    return { en: "Fuel and air metering", ru: "Топливоподача и учёт воздуха", ja: "燃料・空気計量" };
  if (d === "03") return { en: "Ignition system or misfire", ru: "Система зажигания, пропуски", ja: "点火系・失火" };
  if (d === "04") return { en: "Auxiliary emission controls", ru: "Системы снижения токсичности", ja: "排出ガス補助制御" };
  if (d === "05")
    return { en: "Vehicle speed, idle control and auxiliary inputs", ru: "Скорость, холостой ход, вспомогательные входы", ja: "車速・アイドル制御・補助入力" };
  if (d === "06") return { en: "Control module and output circuits", ru: "Блок управления и выходные цепи", ja: "コントロールモジュール・出力回路" };
  if (d === "07" || d === "08" || d === "09") return { en: "Transmission", ru: "Коробка передач", ja: "トランスミッション" };
  return null;
}

export type CodeKind = "generic" | "manufacturer" | "other";

/// Generic P0, P2 and P34–P39 codes are SAE; P1, P30–P33 are the manufacturer's (SAE J2012).
export function codeKind(code: string): CodeKind {
  if (!/^[PCBU][0-3][0-9A-F]{3}$/.test(code)) return "other";
  if (code[0] !== "P") return code[1] === "0" || code[1] === "2" ? "generic" : "manufacturer";
  if (code[1] === "1") return "manufacturer";
  if (code[1] === "3") return /^P3[0-3]/.test(code) ? "manufacturer" : "generic";
  return "generic";
}

export function codeTitle(code: string, lang: Lang): { title: string | null; group: string | null } {
  return { title: T[code]?.[lang] ?? null, group: group(code)?.[lang] ?? null };
}
