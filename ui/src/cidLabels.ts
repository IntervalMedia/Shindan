// Readable names of Consult II values in the three languages. The Data Monitor name stays in
// `CidInfo.dm` and under each tile. A name with "?" is a guess from how the value behaved on the
// FX35; the status tag ("candidate", "bytes") says how far the value itself is checked.
import { hexCid, type CidInfo, type Unit } from "./consultCids";
import type { Lang } from "./i18n";

type L = Record<Lang, string>;
const L = (ru: string, en: string, ja: string): L => ({ ru, en, ja });

const bank = (n: 1 | 2, ru: string, en: string, ja: string): L => L(`${ru}, ряд ${n}`, `${en}, bank ${n}`, `${ja} バンク${n}`);

const ECM: Record<number, L> = {
  0x1201: L("Обороты двигателя", "Engine speed", "エンジン回転数"),
  0x1101: L("Температура охлаждающей жидкости", "Coolant temperature", "冷却水温"),
  0x1106: L("Температура воздуха на впуске", "Intake air temperature", "吸気温度"),
  0x1209: L("Расход воздуха", "Mass air flow", "吸入空気量"),
  0x1204: L("Напряжение ДМРВ", "MAF sensor voltage", "エアフロセンサー電圧"),
  0x1206: bank(1, "Время впрыска", "Injection pulse", "噴射時間"),
  0x1207: bank(2, "Время впрыска", "Injection pulse", "噴射時間"),
  0x1208: L("Базовое время впрыска", "Base fuel schedule", "基本噴射時間"),
  0x1123: bank(1, "Коррекция смеси (альфа)", "Mixture correction (alpha)", "空燃比補正α"),
  0x1124: bank(2, "Коррекция смеси (альфа)", "Mixture correction (alpha)", "空燃比補正α"),
  0x110a: L("Угол опережения зажигания", "Ignition timing", "点火時期"),
  0x1117: L("Расчётная нагрузка", "Calculated load", "計算負荷値"),
  0x120f: L("Датчик дросселя 1", "Throttle sensor 1", "スロットルセンサー1"),
  0x1210: L("Датчик дросселя 2", "Throttle sensor 2", "スロットルセンサー2"),
  0x120d: L("Датчик педали газа 1", "Accelerator pedal sensor 1", "アクセルペダルセンサー1"),
  0x120e: L("Датчик педали газа 2", "Accelerator pedal sensor 2", "アクセルペダルセンサー2"),
  0x1135: bank(1, "Фазы впуска (VVT)", "Intake valve timing (VVT)", "吸気バルブタイミング"),
  0x1138: bank(1, "Клапан VVT", "VVT solenoid", "VVTソレノイド"),
  0x1139: bank(2, "Клапан VVT", "VVT solenoid", "VVTソレノイド"),
  0x1110: L("Клапан продувки адсорбера", "EVAP purge valve", "パージ制御弁"),
  0x1115: L("Давление в системе EVAP", "EVAP system pressure", "EVAP系圧力"),
  0x1103: L("Напряжение бортсети", "Battery voltage", "バッテリー電圧"),
  0x1111: L("Температура топлива", "Fuel temperature", "燃料温度"),
  0x1102: L("Скорость автомобиля", "Vehicle speed", "車速"),
  0x1114: L("Уровень топлива?", "Fuel level?", "燃料残量?"),
  0x112d: L("Коррекция угла зажигания?", "Timing correction?", "点火時期補正?"),
  0x1203: L("Пробег с горящей лампой", "Distance with the MIL on", "MIL点灯後の走行距離"),
  0x1223: L("Давление в кондиционере", "A/C pressure", "エアコン圧力"),
  0x122b: L("Скорость круиз-контроля", "Cruise set speed", "クルーズ設定車速"),
  0x1118: bank(1, "Передний лямбда-зонд", "Front O2 sensor", "フロントO2センサー"),
  0x1119: bank(2, "Передний лямбда-зонд", "Front O2 sensor", "フロントO2センサー"),
  0x111a: bank(1, "Задний лямбда-зонд", "Rear O2 sensor", "リアO2センサー"),
  0x111b: bank(2, "Задний лямбда-зонд", "Rear O2 sensor", "リアO2センサー"),
  0x1125: L("Долговременная коррекция, ряд 1?", "Long-term trim, bank 1?", "長期燃料補正 バンク1?"),
  0x1126: L("Долговременная коррекция, ряд 2?", "Long-term trim, bank 2?", "長期燃料補正 バンク2?"),
  0x112e: L("Коррекция холостого хода?", "Idle speed correction?", "アイドル回転補正?"),
  0x1147: L("Нижний предел альфа, ряд 1?", "Alpha lower limit, bank 1?", "α下限 バンク1?"),
  0x1148: L("Верхний предел альфа, ряд 1?", "Alpha upper limit, bank 1?", "α上限 バンク1?"),
  0x1150: L("Нагрев лямбда-зонда, скважность?", "O2 sensor heater duty?", "O2ヒーターデューティ?"),
  0x112b: L("Состояние EVAP и OBD?", "EVAP and OBD status?", "EVAP・OBD状態?"),
  0x1144: L("Состояние EVAP и OBD?", "EVAP and OBD status?", "EVAP・OBD状態?"),
  0x1146: L("Состояние EVAP?", "EVAP status?", "EVAP状態?"),
  0x1219: L("Обороты шкива (I/P)?", "Pulley speed (I/P)?", "プーリー回転数 (I/P)?"),
  0x121a: L("Скорость автомобиля?", "Vehicle speed?", "車速?"),
  0x121b: L("Базовый впрыск на ХХ, нижний предел?", "Idle base pulse, lower limit?", "アイドル基本噴射 下限?"),
  0x121c: L("Базовый впрыск на ХХ, верхний предел?", "Idle base pulse, upper limit?", "アイドル基本噴射 上限?"),
  0x1221: L("Напряжение ДМРВ на ХХ, нижний предел?", "Idle MAF voltage, lower limit?", "アイドルエアフロ電圧 下限?"),
  0x1222: L("Напряжение ДМРВ на ХХ, верхний предел?", "Idle MAF voltage, upper limit?", "アイドルエアフロ電圧 上限?"),
  0x122a: L("Скорость для круиз-контроля?", "Cruise vehicle speed?", "クルーズ用車速?"),
  0x1163: bank(2, "Фазы впуска (VVT)", "Intake valve timing (VVT)", "吸気バルブタイミング"),
  0x120b: L("Текущий код неисправности?", "Current fault code?", "現在の故障コード?"),
  0x1401: L("Стоп-кадр: код, старший байт", "Freeze frame: code, high byte", "フリーズフレーム：コード上位"),
  0x1402: L("Стоп-кадр: код, младший байт", "Freeze frame: code, low byte", "フリーズフレーム：コード下位"),
  0x1403: L("Стоп-кадр: топливная система, ряд 1", "Freeze frame: fuel system, bank 1", "フリーズフレーム：燃料系 バンク1"),
  0x1404: L("Стоп-кадр: топливная система, ряд 2", "Freeze frame: fuel system, bank 2", "フリーズフレーム：燃料系 バンク2"),
  0x1405: L("Стоп-кадр: расчётная нагрузка", "Freeze frame: calculated load", "フリーズフレーム：計算負荷値"),
  0x1406: L("Стоп-кадр: температура ОЖ", "Freeze frame: coolant temperature", "フリーズフレーム：冷却水温"),
  0x1407: L("Стоп-кадр: долговременная коррекция, ряд 1", "Freeze frame: long-term trim, bank 1", "フリーズフレーム：長期補正 バンク1"),
  0x1408: L("Стоп-кадр: долговременная коррекция, ряд 2", "Freeze frame: long-term trim, bank 2", "フリーズフレーム：長期補正 バンク2"),
  0x1409: L("Стоп-кадр: кратковременная коррекция, ряд 1", "Freeze frame: short-term trim, bank 1", "フリーズフレーム：短期補正 バンク1"),
  0x140a: L("Стоп-кадр: кратковременная коррекция, ряд 2", "Freeze frame: short-term trim, bank 2", "フリーズフレーム：短期補正 バンク2"),
  0x140b: L("Стоп-кадр: обороты, старшая часть", "Freeze frame: engine speed, high part", "フリーズフレーム：回転数 上位"),
  0x140c: L("Стоп-кадр: обороты, младшая часть", "Freeze frame: engine speed, low part", "フリーズフレーム：回転数 下位"),
  0x140d: L("Стоп-кадр: скорость", "Freeze frame: vehicle speed", "フリーズフレーム：車速"),
  0x1410: L("Стоп-кадр: базовое время впрыска", "Freeze frame: base fuel schedule", "フリーズフレーム：基本噴射時間"),
  0x1411: L("Стоп-кадр: температура воздуха", "Freeze frame: intake air temperature", "フリーズフレーム：吸気温度"),
  0x1504: L("Задние лямбда-зонды: диагностика", "Rear O2 sensors: diagnosis", "リアO2センサー：診断"),
  0x1302: L("Выключатели: дроссель, P/N, кондиционер, нагрузки", "Switches: throttle, P/N, A/C, loads", "スイッチ：スロットル、P/N、エアコン、負荷"),
  0x1303: L("Лямбда-зонды: богато / бедно", "O2 sensors: rich / lean", "O2センサー：リッチ／リーン"),
  0x1304: L("Зажигание, вентилятор печки", "Ignition, heater fan", "イグニッション、ヒーターファン"),
  0x1305: L("Тормоз, обучение холостого хода", "Brake, idle air learning", "ブレーキ、アイドル空気量学習"),
  0x1307: L("Кондиционер, холостой ход", "A/C, idle control", "エアコン、アイドル制御"),
  0x1308: L("Реле бензонасоса", "Fuel pump relay", "燃料ポンプリレー"),
  0x1309: L("Клапан вентиляции EVAP", "EVAP vent valve", "EVAPベント弁"),
  0x130a: L("Реле дросселя", "Throttle relay", "スロットルリレー"),
  0x130b: L("Нагрев лямбда-зондов", "O2 sensor heaters", "O2センサーヒーター"),
  0x130c: L("Готовность самопроверок", "Readiness (SRT)", "レディネス (SRT)"),
  0x130d: L("Круиз-контроль, тормоз", "Cruise control, brake", "クルーズ、ブレーキ"),
  0x130e: L("Круиз-контроль, овердрайв", "Cruise control, overdrive", "クルーズ、オーバードライブ"),
  0x130f: L("Связь с другими блоками?", "Communication with other ECUs?", "他ECUとの通信?"),
  0x1313: L("Вентилятор охлаждения", "Cooling fan", "冷却ファン"),
};

const ECM_BITS: Record<number, Record<number, L>> = {
  0x1504: {
    0: L("Ряд 1: диагностика 2 выполнена", "Bank 1: diagnosis 2 done", "バンク1：診断2完了"),
    1: L("Ряд 2: диагностика 2 выполнена", "Bank 2: diagnosis 2 done", "バンク2：診断2完了"),
  },
  0x1302: {
    0: L("Педаль газа отпущена", "Throttle closed", "スロットル全閉"),
    1: L("Стартер", "Starter", "スターター"),
    2: L("P или N", "P or N", "PまたはN"),
    3: L("Нагрузка от ГУР", "Power steering load", "パワステ負荷"),
    4: L("Кондиционер включён", "A/C on", "エアコンON"),
    5: L("Фары или обогрев стекла", "Headlights or defogger", "ヘッドライト／デフォッガー"),
  },
  0x1303: {
    4: L("Задний зонд, ряд 2: богато", "Rear O2, bank 2: rich", "リアO2 バンク2：リッチ"),
    5: L("Задний зонд, ряд 1: богато", "Rear O2, bank 1: rich", "リアO2 バンク1：リッチ"),
    6: L("Передний зонд, ряд 2: богато", "Front O2, bank 2: rich", "フロントO2 バンク2：リッチ"),
    7: L("Передний зонд, ряд 1: богато", "Front O2, bank 1: rich", "フロントO2 バンク1：リッチ"),
  },
  0x1304: {
    4: L("Вентилятор печки", "Heater fan", "ヒーターファン"),
    7: L("Зажигание", "Ignition", "イグニッション"),
  },
  0x1305: {
    2: L("Тормоз", "Brake", "ブレーキ"),
    6: L("Обучение холостого хода выполнено", "Idle air learning done", "アイドル空気量学習済み"),
  },
  0x1307: {
    1: L("Управление холостым ходом", "Idle control", "アイドル制御"),
    6: L("Реле кондиционера", "A/C relay", "エアコンリレー"),
  },
  0x1308: { 3: L("Реле бензонасоса", "Fuel pump relay", "燃料ポンプリレー") },
  0x1309: { 1: L("Клапан вентиляции EVAP", "EVAP vent valve", "EVAPベント弁") },
  0x130a: { 4: L("Реле дросселя", "Throttle relay", "スロットルリレー") },
  0x130b: {
    0: L("Нагрев заднего зонда, ряд 2", "Rear O2 heater, bank 2", "リアO2ヒーター バンク2"),
    1: L("Нагрев заднего зонда, ряд 1", "Rear O2 heater, bank 1", "リアO2ヒーター バンク1"),
    2: L("Нагрев переднего зонда, ряд 2", "Front O2 heater, bank 2", "フロントO2ヒーター バンク2"),
    3: L("Нагрев переднего зонда, ряд 1", "Front O2 heater, bank 1", "フロントO2ヒーター バンク1"),
  },
  0x130c: {
    0: L("Катализатор", "Catalyst", "触媒"),
    2: L("EVAP", "EVAP", "EVAP"),
    5: L("Лямбда-зонды", "O2 sensors", "O2センサー"),
    6: L("Нагрев лямбда-зондов", "O2 sensor heaters", "O2センサーヒーター"),
  },
  0x130d: {
    0: L("Круиз: MAIN", "Cruise: MAIN", "クルーズ：MAIN"),
    1: L("Круиз: CANCEL", "Cruise: CANCEL", "クルーズ：CANCEL"),
    2: L("Круиз: RESUME/ACC", "Cruise: RESUME/ACC", "クルーズ：RESUME/ACC"),
    3: L("Круиз: SET", "Cruise: SET", "クルーズ：SET"),
    4: L("Тормоз 1 (1 — отпущен)", "Brake 1 (1 = released)", "ブレーキ1（1＝解放）"),
    5: L("Тормоз 2 (1 — нажат)", "Brake 2 (1 = pressed)", "ブレーキ2（1＝踏込み）"),
  },
  0x130e: {
    0: L("Круиз: отключение по скорости", "Cruise: speed cut", "クルーズ：車速カット"),
    1: L("Круиз: отключение на малой скорости", "Cruise: low speed cut", "クルーズ：低速カット"),
    2: L("Лампа круиза", "Cruise lamp", "クルーズランプ"),
    3: L("Овердрайв: контроль", "Overdrive monitor", "ODモニター"),
    4: L("Овердрайв: отмена", "Overdrive cancel", "ODキャンセル"),
    5: L("Лампа SET", "SET lamp", "SETランプ"),
  },
  0x130f: {
    0: L("Начало связи", "Initial", "初期"),
    1: L("Передача", "Transmit", "送信"),
    2: L("Коробка передач", "Transmission", "トランスミッション"),
    3: L("VDC/TCS/ABS", "VDC/TCS/ABS", "VDC/TCS/ABS"),
    4: L("Щиток приборов", "Meter", "メーター"),
    5: L("ICC", "ICC", "ICC"),
    6: L("BCM", "BCM", "BCM"),
    7: L("IPDM E/R", "IPDM E/R", "IPDM E/R"),
  },
  0x1313: {
    0: L("Вентилятор: высокая скорость", "Fan: high", "ファン：高"),
    1: L("Вентилятор: средняя скорость", "Fan: medium", "ファン：中"),
    2: L("Вентилятор: низкая скорость", "Fan: low", "ファン：低"),
  },
};

const set = (ru: string, en: string, ja: string, what: L): L => L(`${what.ru}, ${ru}`, `${what.en}, ${en}`, `${what.ja}（${ja}）`);
const commanded = (what: L) => set("задано", "commanded", "指令", what);
const measured = (what: L) => set("измерено", "measured", "実測", what);
const TCC = L("Ток соленоида блокировки ГТ", "Lock-up solenoid current", "ロックアップソレノイド電流");
const LP = L("Ток соленоида давления в магистрали", "Line pressure solenoid current", "ライン圧ソレノイド電流");
const IC = L("Ток соленоида входной муфты", "Input clutch solenoid current", "インプットクラッチソレノイド電流");
const FRB = L("Ток соленоида переднего тормоза", "Front brake solenoid current", "フロントブレーキソレノイド電流");
const DC = L("Ток соленоида прямой муфты", "Direct clutch solenoid current", "ダイレクトクラッチソレノイド電流");
const HLR = L("Ток соленоида муфты High/Low/R", "High/low reverse clutch solenoid current", "ハイ・ローリバースクラッチソレノイド電流");

const TCM_BASE: Record<number, L> = {
  0x1101: L("Скорость автомобиля (по коробке)", "Vehicle speed (transmission)", "車速（トランスミッション）"),
  0x1102: L("Скорость автомобиля (по щитку)", "Vehicle speed (meter)", "車速（メーター）"),
  0x1103: L("Обороты выходного вала", "Output shaft speed", "出力軸回転数"),
  0x1104: L("Обороты турбины", "Turbine speed", "タービン回転数"),
  0x1105: L("Обороты переднего солнечного колеса", "Front sun gear speed", "フロントサンギア回転数"),
  0x1106: L("Обороты переднего водила", "Front carrier speed", "フロントキャリア回転数"),
  0x1107: L("Обороты двигателя", "Engine speed", "エンジン回転数"),
  0x1108: L("Проскальзывание ГТ", "Converter slip", "トルコンスリップ"),
  0x1109: L("Педаль газа", "Accelerator position", "アクセル開度"),
  0x110a: L("Дроссель", "Throttle position", "スロットル開度"),
  0x110b: L("Температура ATF 1", "ATF temperature 1", "ATF温度1"),
  0x110c: L("Температура ATF 2", "ATF temperature 2", "ATF温度2"),
  0x110d: L("Датчик температуры ATF 1, напряжение", "ATF temperature sensor 1 voltage", "ATF温度センサー1電圧"),
  0x110e: L("Датчик температуры ATF 2, напряжение", "ATF temperature sensor 2 voltage", "ATF温度センサー2電圧"),
};

const TCM: Record<number, L> = {
  ...TCM_BASE,
  0x110f: L("Напряжение питания", "Supply voltage", "電源電圧"),
  0x1110: commanded(TCC),
  0x1111: commanded(LP),
  0x1112: commanded(IC),
  0x1113: commanded(FRB),
  0x1114: commanded(DC),
  0x1115: commanded(HLR),
  0x1116: measured(TCC),
  0x1117: measured(LP),
  0x1118: measured(IC),
  0x1119: measured(FRB),
  0x111a: measured(DC),
  0x111b: measured(HLR),
  0x111c: L("Передаточное число", "Gear ratio", "ギア比"),
  0x111d: L("Калибровочный номер 1", "Calibration ID 1", "キャリブレーションID 1"),
  0x111e: L("Калибровочный номер 2", "Calibration ID 2", "キャリブレーションID 2"),
  0x111f: L("Калибровочный номер 3", "Calibration ID 3", "キャリブレーションID 3"),
  // 1121–112E repeat 1101–110E (2026-12-06); seen for 1124, 1126–1128, 112B–112E.
  ...Object.fromEntries(
    Object.entries(TCM_BASE).map(([cid, l]) => {
      const seen = [0x1104, 0x1106, 0x1107, 0x1108, 0x110b, 0x110c, 0x110d, 0x110e].includes(Number(cid));
      const q = seen ? "" : "?";
      return [Number(cid) + 0x20, L(`${l.ru} (копия)${q}`, `${l.en} (copy)${q}`, `${l.ja}（コピー）${q}`)];
    }),
  ),
  0x113c: L("Передаточное число, второе?", "Gear ratio, second?", "ギア比 (第2)?"),
  // 1202–1207 never changed: engine off or running, 2026-12-05 and 06.
  ...Object.fromEntries(
    [0x1202, 0x1203, 0x1204, 0x1205, 0x1206, 0x1207].map((cid, i) => [
      cid,
      L(`Выученное значение ${i + 1}?`, `Learned value ${i + 1}?`, `学習値${i + 1}?`),
    ]),
  ),
  0x1301: L("Датчик P/N: контакты", "Park/neutral switch contacts", "PNPスイッチ接点"),
  0x1302: L("Реле давления ATF", "ATF pressure switches", "ATF圧力スイッチ"),
  0x1303: L("Ручной режим", "Manual mode", "マニュアルモード"),
  0x1304: L("Круиз, тормоз, кнопки", "Cruise, brake, buttons", "クルーズ、ブレーキ、ボタン"),
  0x1305: L("Сигналы TCS и ACC", "TCS and ACC signals", "TCS・ACC信号"),
  0x1307: L("Индикатор положения", "Position indicator", "ポジション表示"),
  0x1309: L("Реле стартера, фонарь заднего хода", "Starter relay, back-up lamp", "スターターリレー、バックランプ"),
  0x130a: L("Положение селектора?", "Selector position?", "セレクター位置?"),
  0x130b: L("Передача", "Gear", "ギア"),
  0x130d: L("Следующая передача", "Next gear", "次のギア"),
  0x130f: L("Режим переключения", "Shift mode", "変速モード"),
  0x1310: L("Передача в ручном режиме", "Manual mode gear", "マニュアルモードのギア"),
};

const contact = (n: number) => L(`Контакт ${n}`, `Contact ${n}`, `接点${n}`);
const pres = (n: number) => L(`Реле давления ${n}`, `Pressure switch ${n}`, `圧力スイッチ${n}`);
const TCM_BITS: Record<number, Record<number, L>> = {
  0x1301: { 0: contact(1), 1: contact(2), 2: contact(3), 3: contact(4) },
  0x1302: { 0: pres(1), 1: pres(2), 2: pres(3), 3: pres(4), 4: pres(5), 5: pres(6) },
  0x1303: {
    0: L("Ручной режим", "Manual mode", "マニュアルモード"),
    1: L("Обычный режим", "Automatic mode", "通常モード"),
    2: L("Рычаг: +", "Lever: +", "レバー：＋"),
    3: L("Рычаг: −", "Lever: −", "レバー：−"),
    5: L("Кнопка понижения", "Shift down switch", "シフトダウンスイッチ"),
  },
  0x1304: {
    0: L("Круиз включён", "Cruise on", "クルーズON"),
    1: L("Круиз: запрет овердрайва", "Cruise: overdrive cut", "クルーズ：ODカット"),
    2: L("Кнопка Power", "Power shift switch", "パワーシフトスイッチ"),
    3: L("Тормоз", "Brake", "ブレーキ"),
    4: L("Кнопка Hold", "Hold switch", "ホールドスイッチ"),
    5: L("Кнопка OD", "OD switch", "ODスイッチ"),
    6: L("Положение 1", "1st position switch", "1速ポジションスイッチ"),
  },
  0x1305: {
    0: L("Сигнал TCS 2", "TCS signal 2", "TCS信号2"),
    1: L("Сигнал TCS 1", "TCS signal 1", "TCS信号1"),
    2: L("TCS: удержание передачи", "TCS: hold gear", "TCS：ギア保持"),
    3: L("Сигнал ACC", "ACC signal", "ACC信号"),
    4: L("ACC: запрет овердрайва", "ACC: overdrive cut", "ACC：ODカット"),
    5: L("Сигнал ABS", "ABS signal", "ABS信号"),
  },
  0x1307: {
    0: L("P", "P", "P"),
    1: L("R", "R", "R"),
    2: L("N", "N", "N"),
    3: L("D", "D", "D"),
    4: L("4", "4", "4"),
    5: L("3", "3", "3"),
    6: L("2", "2", "2"),
    7: L("1", "1", "1"),
  },
  0x1309: {
    0: L("Соленоид ON/OFF", "ON/OFF solenoid", "ON/OFFソレノイド"),
    1: L("Реле стартера", "Starter relay", "スターターリレー"),
    2: L("Фонарь заднего хода", "Back-up lamp", "バックランプ"),
    5: L("Реле стартера, контроль", "Starter relay monitor", "スターターリレーモニター"),
    7: L("Соленоид ON/OFF, контроль", "ON/OFF solenoid monitor", "ON/OFFソレノイドモニター"),
  },
};

const AWD: Record<number, L> = {
  0x1110: L("Ток соленоида муфты", "Coupling solenoid current", "カップリングソレノイド電流"),
  // Side from turns, front/rear from the larger radius of the front axle (2026-12-06).
  0x1202: L("Скорость колеса: переднее правое", "Wheel speed: front right", "車輪速：右前"),
  0x1203: L("Скорость колеса: переднее левое", "Wheel speed: front left", "車輪速：左前"),
  0x1204: L("Скорость колеса: заднее правое", "Wheel speed: rear right", "車輪速：右後"),
  0x1205: L("Скорость колеса: заднее левое", "Wheel speed: rear left", "車輪速：左後"),
  0x1109: L("Педаль газа?", "Accelerator?", "アクセル?"),
  0x110d: L("Дроссель?", "Throttle?", "スロットル?"),
  0x110b: L("Момент двигателя?", "Engine torque?", "エンジントルク?"),
  0x110c: L("Момент двигателя, второй?", "Engine torque, second?", "エンジントルク (第2)?"),
  0x1106: L("Напряжение питания?", "Supply voltage?", "電源電圧?"),
  0x1305: L("Сигналы от ABS/VDC", "Signals from ABS/VDC", "ABS/VDCからの信号"),
  0x1301: L("Тормоз, реле муфты?", "Brake, coupling relay?", "ブレーキ、カップリングリレー?"),
  0x1302: L("Работа двигателя", "Engine running", "エンジン作動"),
};

const AWD_BITS: Record<number, Record<number, L>> = {
  0x1305: {
    3: L("Работает ABS или VDC", "ABS or VDC active", "ABSまたはVDC作動"),
    5: L("Работает ABS или VDC (второй)", "ABS or VDC active (second)", "ABSまたはVDC作動（第2）"),
  },
  0x1301: {
    4: L("Не тормозит", "Not braking", "ブレーキなし"),
    5: L("Реле муфты включено", "Coupling relay on", "カップリングリレーON"),
  },
  0x1302: {
    2: L("Двигатель стоит", "Engine stopped", "エンジン停止"),
    3: L("Двигатель работает", "Engine running", "エンジン作動"),
  },
};

const absWheel = (ru: string, en: string, ja: string) => L(`Скорость колеса: ${ru}`, `Wheel speed: ${en}`, `車輪速：${ja}`);
const absRpm = (ru: string, en: string, ja: string) => L(`Обороты колеса: ${ru}`, `Wheel rpm: ${en}`, `車輪回転数：${ja}`);
const ABS: Record<number, L> = {
  0x1102: absWheel("переднее левое", "front left", "左前"),
  0x1103: absWheel("переднее правое", "front right", "右前"),
  0x1104: absWheel("заднее левое", "rear left", "左後"),
  0x1105: absWheel("заднее правое", "rear right", "右後"),
  0x1115: L("Педаль газа (по CAN)", "Accelerator (over CAN)", "アクセル（CAN経由）"),
  0x1117: L("Поперечное ускорение", "Lateral acceleration", "横加速度"),
  0x1118: L("Напряжение питания ABS", "ABS supply voltage", "ABS電源電圧"),
  0x111a: L("Продольное ускорение", "Longitudinal acceleration", "前後加速度"),
  0x1201: L("Обороты двигателя (вариант)", "Engine speed (alternative)", "エンジン回転数（別項目）"),
  0x1202: L("Обороты двигателя", "Engine speed", "エンジン回転数"),
  0x1208: L("Угол поворота руля", "Steering angle", "舵角"),
  0x1209: L("Давление в тормозах", "Brake pressure", "ブレーキ圧"),
  0x120c: absRpm("переднее правое", "front right", "右前"),
  0x120d: absRpm("переднее левое", "front left", "左前"),
  0x120e: absRpm("заднее правое", "rear right", "右後"),
  0x120f: absRpm("заднее левое", "rear left", "左後"),
  0x1210: L("Скорость рыскания", "Yaw rate", "ヨーレート"),
  0x1307: L("Передача", "Gear", "ギア"),
  0x1301: L("Клапаны передних колёс", "Front wheel valves", "前輪バルブ"),
  0x1302: L("Клапаны задних колёс", "Rear wheel valves", "後輪バルブ"),
  0x1303: L("Лампы, реле, выключатели", "Lamps, relays, switches", "ランプ・リレー・スイッチ"),
  0x1305: L("Запросы к двигателю", "Requests to the engine", "エンジンへの要求"),
  0x1306: L("Системы: работа и отказы", "Systems: operation and failures", "システム：作動と故障"),
  0x1308: L("Селектор", "Selector", "セレクター"),
  0x1309: L("Прокрутка стартером", "Cranking", "クランキング"),
  0x130d: L("Уровень жидкости, стояночный тормоз", "Fluid level, parking brake", "液面・パーキングブレーキ"),
  0x130f: L("Положение селектора", "Selector position", "セレクター位置"),
  0x1310: L("Полный привод", "AWD", "AWD"),
  0x1312: L("Клапаны VDC", "VDC valves", "VDCバルブ"),
  0x1313: L("Привод", "Drivetrain", "駆動方式"),
};
const ABS_BITS: Record<number, Record<number, L>> = {
  0x1303: {
    1: L("Стоп-сигнал", "Stop lamp switch", "ストップランプスイッチ"),
    2: L("Лампа ABS", "ABS lamp", "ABS警告灯"),
    3: L("Реле насоса", "Motor relay", "モーターリレー"),
    4: L("Реле актуатора", "Actuator relay", "アクチュエーターリレー"),
    5: L("Лампа VDC OFF", "VDC OFF lamp", "VDC OFFランプ"),
    6: L("Кнопка VDC OFF", "VDC OFF switch", "VDC OFFスイッチ"),
    7: L("Лампа SLIP или EBD?", "SLIP or EBD lamp?", "SLIPまたはEBDランプ？"),
  },
  0x1306: {
    0: L("EBD работает", "EBD operating", "EBD作動"),
    1: L("ABS работает", "ABS operating", "ABS作動"),
    2: L("TCS работает", "TCS operating", "TCS作動"),
    3: L("VDC работает", "VDC operating", "VDC作動"),
    4: L("Отказ EBD", "EBD failure", "EBD故障"),
    5: L("Отказ ABS", "ABS failure", "ABS故障"),
    6: L("Отказ TCS", "TCS failure", "TCS故障"),
    7: L("Отказ VDC", "VDC failure", "VDC故障"),
  },
  0x1309: { 7: L("Прокрутка стартером", "Cranking", "クランキング") },
  0x130d: { 1: L("Уровень тормозной жидкости", "Brake fluid level", "ブレーキ液面"), 2: L("Стояночный тормоз?", "Parking brake?", "パーキングブレーキ？") },
  0x1310: { 7: L("Запрос: отказ полного привода", "AWD failure request", "4WD故障要求") },
  0x1313: { 2: L("Полный привод (1) / задний (0)", "AWD (1) / 2WD (0)", "4WD（1）/2WD（0）") },
};
const NAMES: Record<Unit, Record<number, L>> = { ecm: ECM, tcm: TCM, awd: AWD, abs: ABS };
const BITS: Record<Unit, Record<number, Record<number, L>>> = { ecm: ECM_BITS, tcm: TCM_BITS, awd: AWD_BITS, abs: ABS_BITS };

/// The list with readable names in `lang`; the Data Monitor name moves to `dm`.
export function localize(list: CidInfo[], unit: Unit, lang: Lang): CidInfo[] {
  return list.map((c) => {
    const name = NAMES[unit][c.cid]?.[lang];
    const bits = BITS[unit][c.cid];
    const switches =
      c.switches && bits
        ? Object.fromEntries(Object.entries(c.switches).map(([b, n]) => [b, bits[Number(b)]?.[lang] ?? n]))
        : c.switches;
    if (!name && switches === c.switches) return c;
    const dm = name && c.name !== hexCid(c.cid) ? c.name : c.dm;
    return { ...c, name: name ?? c.name, dm, switches };
  });
}
