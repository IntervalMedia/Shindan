// Titles of Nissan manufacturer codes (P1xxx) for the 2003 Infiniti FX35 VQ35DE engine ECU, in our
// own short words from the facts of its service manual: section EC, DTC index (EC-15…EC-21), and the
// page each code's diagnosis starts on (the manual's own index). Codes on other engines or years
// may mean something else, so the interface says which manual a title comes from.

import type { Lang } from "./i18n";

interface NissanCode {
  page: string;
  ru: string;
  en: string;
  ja: string;
}

const C: Record<string, NissanCode> = {};

function add(codes: string[], page: string, en: string, ru: string, ja: string) {
  for (const c of codes) C[c] = { page, en, ru, ja };
}

add(["P1065"], "EC-412", "ECM power supply (back-up memory) circuit", "Питание блока двигателя (резервная память)", "ECM電源（バックアップメモリー）回路");
add(["P1111"], "EC-416", "Intake valve timing control solenoid circuit, bank 1", "Цепь клапана фазовращателя впуска, ряд 1", "吸気バルブタイミング制御ソレノイド回路 バンク1");
add(["P1136"], "EC-416", "Intake valve timing control solenoid circuit, bank 2", "Цепь клапана фазовращателя впуска, ряд 2", "吸気バルブタイミング制御ソレノイド回路 バンク2");
add(["P1121"], "EC-423", "Electric throttle actuator: throttle not where expected", "Электронный дроссель: заслонка не в заданном положении", "電子スロットルアクチュエーター：開度が想定と異なる");
add(["P1122"], "EC-425", "Electric throttle control does not work properly", "Электронный дроссель: управление работает неправильно", "電子スロットル制御の作動不良");
add(["P1124", "P1126"], "EC-431", "Throttle control motor relay", "Реле мотора дроссельной заслонки", "スロットル制御モーターリレー");
add(["P1128"], "EC-436", "Throttle control motor circuit short", "Замыкание в цепи мотора дроссельной заслонки", "スロットル制御モーター回路短絡");
add(["P1143"], "EC-441", "Front O2 sensor, bank 1: lean shift", "Передний лямбда-зонд, ряд 1: смещение в бедную сторону", "フロントO2センサー バンク1：リーン側シフト");
add(["P1163"], "EC-441", "Front O2 sensor, bank 2: lean shift", "Передний лямбда-зонд, ряд 2: смещение в бедную сторону", "フロントO2センサー バンク2：リーン側シフト");
add(["P1144"], "EC-447", "Front O2 sensor, bank 1: rich shift", "Передний лямбда-зонд, ряд 1: смещение в богатую сторону", "フロントO2センサー バンク1：リッチ側シフト");
add(["P1164"], "EC-447", "Front O2 sensor, bank 2: rich shift", "Передний лямбда-зонд, ряд 2: смещение в богатую сторону", "フロントO2センサー バンク2：リッチ側シフト");
add(["P1146"], "EC-454", "Rear O2 sensor, bank 1: low voltage not reached", "Задний лямбда-зонд, ряд 1: не опускается до нижнего напряжения", "リアO2センサー バンク1：最低電圧に達しない");
add(["P1166"], "EC-454", "Rear O2 sensor, bank 2: low voltage not reached", "Задний лямбда-зонд, ряд 2: не опускается до нижнего напряжения", "リアO2センサー バンク2：最低電圧に達しない");
add(["P1147"], "EC-465", "Rear O2 sensor, bank 1: high voltage not reached", "Задний лямбда-зонд, ряд 1: не поднимается до верхнего напряжения", "リアO2センサー バンク1：最高電圧に達しない");
add(["P1167"], "EC-465", "Rear O2 sensor, bank 2: high voltage not reached", "Задний лямбда-зонд, ряд 2: не поднимается до верхнего напряжения", "リアO2センサー バンク2：最高電圧に達しない");
add(["P1148"], "EC-476", "Closed-loop fuel control does not start, bank 1", "Нет работы по лямбда-зонду (замкнутый контур), ряд 1", "クローズドループ制御が作動しない バンク1");
add(["P1168"], "EC-476", "Closed-loop fuel control does not start, bank 2", "Нет работы по лямбда-зонду (замкнутый контур), ряд 2", "クローズドループ制御が作動しない バンク2");
add(["P1211"], "EC-478", "Fault reported by the ABS/TCS unit", "Неисправность, о которой сообщил блок ABS/TCS", "ABS/TCSユニットからの故障情報");
add(["P1212"], "EC-479", "No data from the ABS/TCS unit (communication line)", "Нет связи с блоком ABS/TCS", "ABS/TCSユニットとの通信なし");
add(["P1217"], "EC-480", "Engine overheating", "Перегрев двигателя", "エンジンオーバーヒート");
add(["P1225"], "EC-493", "Closed throttle position learning value out of range", "Обучение закрытого положения дросселя: значение вне пределов", "スロットル全閉位置学習値が範囲外");
add(["P1226"], "EC-495", "Closed throttle position learning keeps failing", "Обучение закрытого положения дросселя не проходит", "スロットル全閉位置学習が繰り返し失敗");
add(["P1229"], "EC-497", "Sensor power supply circuit", "Цепь питания датчиков", "センサー電源回路");
add(["P1444"], "EC-502", "EVAP purge volume control valve", "Клапан продувки адсорбера EVAP", "EVAPパージボリュームコントロールバルブ");
add(["P1446"], "EC-510", "EVAP canister vent control valve stays closed", "Клапан вентиляции адсорбера EVAP остаётся закрытым", "EVAPキャニスターベントバルブが閉じたまま");
add(["P1564"], "EC-516, EC-523", "Cruise control steering switch signal", "Сигнал кнопок круиз-контроля на руле", "クルーズコントロール ステアリングスイッチ信号");
add(["P1568"], "EC-529", "Intelligent cruise control unit signal", "Сигнал блока адаптивного круиз-контроля", "インテリジェントクルーズコントロールユニット信号");
add(["P1572"], "EC-530, EC-540", "Cruise control brake switch", "Выключатель тормоза для круиз-контроля", "クルーズコントロール用ブレーキスイッチ");
add(["P1574"], "EC-548, EC-550", "Cruise control: two speed signals disagree", "Круиз-контроль: два сигнала скорости расходятся", "クルーズコントロール：2つの車速信号の不一致");
add(["P1610", "P1611", "P1612", "P1613", "P1614", "P1615"], "EC-82", "Immobilizer (NATS)", "Иммобилайзер (NATS)", "イモビライザー（NATS）");
add(["P1705"], "AT-145", "Throttle position signal to the A/T", "Сигнал положения дросселя для АКПП", "A/T用スロットル位置信号");
add(["P1706"], "EC-552", "Park/neutral position switch", "Датчик положения P/N", "パーク/ニュートラル位置スイッチ");
add(["P1716"], "AT-149", "A/T turbine speed sensor", "Датчик оборотов турбины АКПП", "A/Tタービン回転センサー");
add(["P1730"], "AT-153", "A/T interlock", "Блокировка АКПП (interlock)", "A/Tインターロック");
add(["P1752"], "AT-158", "A/T input clutch solenoid circuit", "Цепь соленоида входной муфты АКПП", "A/Tインプットクラッチソレノイド回路");
add(["P1754"], "AT-160", "A/T input clutch solenoid function", "Работа соленоида входной муфты АКПП", "A/Tインプットクラッチソレノイド機能");
add(["P1757"], "AT-162", "A/T front brake solenoid circuit", "Цепь соленоида переднего тормоза АКПП", "A/Tフロントブレーキソレノイド回路");
add(["P1759"], "AT-164", "A/T front brake solenoid function", "Работа соленоида переднего тормоза АКПП", "A/Tフロントブレーキソレノイド機能");
add(["P1762"], "AT-166", "A/T direct clutch solenoid circuit", "Цепь соленоида муфты прямой передачи АКПП", "A/Tダイレクトクラッチソレノイド回路");
add(["P1764"], "AT-168", "A/T direct clutch solenoid function", "Работа соленоида муфты прямой передачи АКПП", "A/Tダイレクトクラッチソレノイド機能");
add(["P1767"], "AT-170", "A/T high and low reverse clutch solenoid circuit", "Цепь соленоида муфты High & Low Reverse АКПП", "A/Tハイ&ローリバースクラッチソレノイド回路");
add(["P1769"], "AT-172", "A/T high and low reverse clutch solenoid function", "Работа соленоида муфты High & Low Reverse АКПП", "A/Tハイ&ローリバースクラッチソレノイド機能");
add(["P1772"], "AT-174", "A/T low coast brake solenoid circuit", "Цепь соленоида тормоза Low Coast АКПП", "A/Tローコーストブレーキソレノイド回路");
add(["P1774"], "AT-176", "A/T low coast brake solenoid function", "Работа соленоида тормоза Low Coast АКПП", "A/Tローコーストブレーキソレノイド機能");
add(["P1805"], "EC-557", "Brake switch signal missing while driving", "Нет сигнала выключателя тормоза при движении", "走行中にブレーキスイッチ信号がない");

/// The FX35 2003 manual's meaning of a Nissan code, with its page; `null` if it is not listed there.
export function nissanTitle(code: string, lang: Lang): { title: string; page: string } | null {
  const c = C[code];
  return c ? { title: c[lang], page: c.page } : null;
}
