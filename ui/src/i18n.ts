// Interface texts. Param ids, units and error kinds come from the backend; everything shown to
// the user is translated here (Japanese in i18n-ja.ts).

import { ja } from "./i18n-ja";

export type Lang = "ru" | "en" | "ja";

const ru = {
  nav: { diag: "Диагностика", recordings: "Записи" },
  subtitle: "Nissan / Infiniti 2002–2008 · K-line",
  demoBanner: "Демо: симулятор, данные выдуманные",

  connectTitle: "Подключение",
  connectHint: "Кабель K-K-L в разъёме OBD-II под рулём, зажигание включено (двигатель можно не заводить).",
  port: "Порт",
  refresh: "Обновить",
  noPorts: "Порты не найдены. Вставьте кабель и нажмите «Обновить».",
  connect: "Подключиться",
  simulator: "Демо",
  simulatorHint: "симулятор без машины",
  advanced: "Дополнительно",
  protocol: "Протокол",
  protocols: {
    auto: "Автоматически",
    "iso14230-fast": "ISO 14230 (KWP2000), быстрая инициализация",
    "iso14230-slow": "ISO 14230 (KWP2000), инициализация 5 бод",
    iso9141: "ISO 9141-2, инициализация 5 бод",
  },
  wake: "Импульс пробуждения",
  wakes: { break: "Сигнал break (по умолчанию)", "zero-byte": "Байт 00 на 360 бод" },
  traceOpt: "Записывать журнал обмена (для разбора проблем со связью)",
  latencyTip:
    "Совет: для кабеля FTDI в «Диспетчере устройств» → порт → «Параметры порта» → «Дополнительно» поставьте Latency Timer = 1 мс. С 16 мс по умолчанию связь может не установиться.",
  chips: {
    ftdi: "FTDI",
    "ftdi-disabled": "FTDI: поддельный чип отключён драйвером",
    ch340: "CH340",
    pl2303: "PL2303",
    usb: "USB",
  },
  chipWarn: {
    "ftdi-disabled":
      "ID устройства FTDI с PID 0000: драйвер FTDI отключил поддельный чип. Кабель работать не будет — нужен другой кабель или старый драйвер.",
    ch340: "Кабель на CH340: быстрая инициализация через него часто не проходит. Лучше кабель на FTDI.",
    pl2303: "Кабель на PL2303: быстрая инициализация может не пройти. Лучше кабель на FTDI.",
  },
  stages: { wake: "Пробуждаю блок…", pids: "Узнаю поддерживаемые параметры…", info: "Читаю VIN и номер калибровки…" },
  readOnly: "Программа только читает: не стирает коды и ничего не включает в машине.",

  errors: {
    io: "Ошибка порта",
    "no-answer": "Блок не отвечает. Зажигание включено? Кабель вставлен до конца? Попробуйте другой протокол или способ пробуждения.",
    "key-bytes": "Блок ответил незнакомыми ключевыми байтами",
    timeout: "Блок замолчал посреди ответа",
    echo: "Кабель не вернул отправленный байт: проверьте кабель",
    checksum: "Испорченный ответ (контрольная сумма)",
    framing: "Ответ не по формату",
    negative: "Блок отказал в запросе",
    "not-connected": "Нет подключения",
    "not-recording": "Запись не идёт",
    port: "Не удалось открыть порт",
    files: "Ошибка файла",
    internal: "Внутренняя ошибка",
  } as Record<string, string>,
  lost: "Связь с блоком потеряна.",

  connected: {
    protocol: "Протокол",
    keyBytes: "ключевые байты",
    ecu: "Блок",
    ecus: "Ответили блоки",
    vin: "VIN",
    calid: "Калибровка",
    echo: "эхо кабеля",
    disconnect: "Отключиться",
    trace: "Журнал обмена",
    none: "—",
  },
  tabs: { codes: "Коды", readiness: "Готовность", live: "Живые данные" },

  codes: {
    read: "Прочитать коды",
    reading: "Читаю…",
    readAt: "Прочитано в",
    mil: "Лампа Check Engine",
    milOn: "горит",
    milOff: "не горит",
    stored: "Подтверждённые коды (режим 03)",
    pending: "Ожидающие коды (режим 07)",
    pendingHint: "Неисправность замечена в текущей или прошлой поездке, но ещё не подтверждена.",
    none: "Нет кодов",
    freeze: "Стоп-кадр",
    freezeHint: "Значения в момент, когда блок сохранил код",
    generic: "общий код SAE",
    manufacturer: "код производителя: смысл — в руководстве по ремонту",
    noTitle: "нет описания",
    manualLater: "Что проверить для этого двигателя — появится после сверки с руководством по ремонту.",
    ecu: "Блок",
    notRead: "Коды ещё не читались.",
  },

  readiness: {
    title: "Готовность мониторов",
    hint: "Самопроверки, которые блок проводит во время езды. После стирания кодов или отключения аккумулятора они сбрасываются и проходят заново за несколько поездок. EVAP обычно проверяется последним.",
    continuous: "постоянно",
    perDrive: "раз за поездку",
    complete: "пройден",
    incomplete: "не пройден",
    unsupported: "нет",
    names: {
      misfire: "Пропуски воспламенения",
      fuel: "Топливная система",
      components: "Компоненты",
      catalyst: "Катализатор",
      heated_catalyst: "Подогрев катализатора",
      evap: "Улавливание паров топлива (EVAP)",
      secondary_air: "Вторичный воздух",
      ac_refrigerant: "Хладагент кондиционера",
      o2_sensor: "Лямбда-зонды",
      o2_heater: "Подогрев лямбда-зондов",
      egr: "Рециркуляция газов (EGR)",
    } as Record<string, string>,
    diesel: "Блок сообщает о дизеле: мониторы катализатора и т. п. не показаны.",
    readFirst: "Нажмите «Прочитать коды» — готовность читается вместе с ними.",
  },

  live: {
    start: "Старт",
    stop: "Стоп",
    record: "Записывать",
    recordingTo: "Запись",
    mark: "Метка",
    markPlaceholder: "Например: 2500 об/мин",
    choose: "Параметры",
    all: "все",
    none: "снять",
    rate: "опросов/с",
    hint: "Параметры опрашиваются по очереди: быстрые (обороты, лямбда-зонды, кратковременные коррекции, ДМРВ, УОЗ, нагрузка, дроссель) — чаще, медленные (температуры, долговременные коррекции, состояние топливной системы) — реже. Скорость задаёт блок: по ISO 9141-2 (как у FX35 2003) около 5 запросов в секунду на всех, по ISO 14230 — больше. Меньше параметров — чаще обновление.",
    saved: "Запись сохранена",
    stopped: "Живые данные остановлены",
    markPlaced: (text: string, at: string) => `метка «${text}» — ${at}`,
  },

  fuelStatus: {
    0: "—",
    1: "разомкнутый контур: двигатель не прогрет",
    2: "замкнутый контур (по лямбда-зонду)",
    4: "разомкнутый: режим движения (мощность / торможение)",
    8: "разомкнутый: неисправность системы",
    16: "замкнутый, но неисправен датчик обратной связи",
  } as Record<number, string>,

  params: {
    fuel_sys1: "Топливная система, ряд 1",
    fuel_sys2: "Топливная система, ряд 2",
    load: "Расчётная нагрузка",
    ect: "Температура ОЖ",
    stft1: "Кратковременная коррекция, ряд 1",
    ltft1: "Долговременная коррекция, ряд 1",
    stft2: "Кратковременная коррекция, ряд 2",
    ltft2: "Долговременная коррекция, ряд 2",
    map: "Давление во впуске",
    rpm: "Обороты",
    speed: "Скорость",
    timing: "Угол опережения зажигания",
    iat: "Температура впускного воздуха",
    maf: "Расход воздуха (ДМРВ)",
    tps: "Положение дросселя",
    runtime: "Время с запуска",
    mil_distance: "Пробег с горящей лампой",
    evap_purge: "Продувка адсорбера (заданная)",
    fuel_level: "Уровень топлива",
    warmups: "Прогревов после стирания кодов",
    clear_distance: "Пробег после стирания кодов",
    baro: "Атмосферное давление",
    cat_b1s1: "Т катализатора, ряд 1, датчик 1",
    cat_b2s1: "Т катализатора, ряд 2, датчик 1",
    cat_b1s2: "Т катализатора, ряд 1, датчик 2",
    cat_b2s2: "Т катализатора, ряд 2, датчик 2",
    module_voltage: "Напряжение блока",
    abs_load: "Абсолютная нагрузка",
    lambda_cmd: "Заданная лямбда",
    rel_tps: "Дроссель, относительное",
    ambient: "Температура снаружи",
    tps_b: "Дроссель B",
    app_d: "Педаль газа D",
    app_e: "Педаль газа E",
    throttle_cmd: "Дроссель (заданный)",
  } as Record<string, string>,
  o2: (bank: string, sensor: string) => `Лямбда-зонд, ряд ${bank}, датчик ${sensor}`,
  o2trim: (bank: string, sensor: string) => `Коррекция по зонду, ряд ${bank}, датчик ${sensor}`,

  recordings: {
    title: "Записи",
    empty: "Записей пока нет. Включите «Записывать» на вкладке «Живые данные».",
    openFolder: "Открыть папку",
    openLogs: "Журналы обмена",
    simulated: "демо",
    cutOff: "оборвана",
    select: "Выберите запись слева.",
    started: "Начало",
    duration: "Длительность",
    source: "Источник",
    codesAt: "Коды прочитаны",
    hint: "Колесо мыши — масштаб, перетаскивание — сдвиг, двойной щелчок — вся запись.",
    skipped: "непрочитанных строк",
    pending: "ожидающий",
    bundle: "Собрать архив для разработчика",
    bundleHint:
      "Записи, журналы обмена и журнал программы — в один zip в папке «For the developer». В интернет ничего не отправляется: файл можно приложить к сообщению об ошибке.",
  },
  units: { rpm: "об/мин", "km/h": "км/ч", "g/s": "г/с", kPa: "кПа", s: "с", km: "км", V: "В" } as Record<string, string>,
};

export type Dict = typeof ru;

const en: Dict = {
  nav: { diag: "Diagnostics", recordings: "Recordings" },
  subtitle: "Nissan / Infiniti 2002–2008 · K-line",
  demoBanner: "Demo: simulator, made-up data",

  connectTitle: "Connect",
  connectHint: "K-K-L cable in the OBD-II socket under the steering wheel, ignition on (the engine may stay off).",
  port: "Port",
  refresh: "Refresh",
  noPorts: "No ports found. Plug in the cable and press Refresh.",
  connect: "Connect",
  simulator: "Demo",
  simulatorHint: "simulator, no car",
  advanced: "Advanced",
  protocol: "Protocol",
  protocols: {
    auto: "Automatic",
    "iso14230-fast": "ISO 14230 (KWP2000), fast init",
    "iso14230-slow": "ISO 14230 (KWP2000), 5-baud init",
    iso9141: "ISO 9141-2, 5-baud init",
  },
  wake: "Wake-up pulse",
  wakes: { break: "Break signal (default)", "zero-byte": "Byte 00 at 360 baud" },
  traceOpt: "Write an exchange log (for link problems)",
  latencyTip:
    "Tip: for an FTDI cable set Device Manager → port → Port Settings → Advanced → Latency Timer = 1 ms. With the default 16 ms the link may fail.",
  chips: {
    ftdi: "FTDI",
    "ftdi-disabled": "FTDI: counterfeit chip disabled by the driver",
    ch340: "CH340",
    pl2303: "PL2303",
    usb: "USB",
  },
  chipWarn: {
    "ftdi-disabled":
      "FTDI device ID with PID 0000: the FTDI driver has disabled a counterfeit chip. This cable will not work — use another cable or an older driver.",
    ch340: "CH340 cable: the fast init often fails through it. An FTDI cable is better.",
    pl2303: "PL2303 cable: the fast init may fail. An FTDI cable is better.",
  },
  stages: { wake: "Waking the ECU…", pids: "Asking for supported values…", info: "Reading VIN and calibration ID…" },
  readOnly: "The program only reads: it does not clear codes or switch anything on the car.",

  errors: {
    io: "Port error",
    "no-answer": "The ECU does not answer. Ignition on? Cable fully in? Try another protocol or wake-up method.",
    "key-bytes": "The ECU answered with unknown key bytes",
    timeout: "The ECU went quiet in the middle of an answer",
    echo: "The cable did not return the byte sent: check the cable",
    checksum: "Corrupted answer (checksum)",
    framing: "Malformed answer",
    negative: "The ECU refused the request",
    "not-connected": "Not connected",
    "not-recording": "Not recording",
    port: "Could not open the port",
    files: "File error",
    internal: "Internal error",
  },
  lost: "Lost the link to the ECU.",

  connected: {
    protocol: "Protocol",
    keyBytes: "key bytes",
    ecu: "ECU",
    ecus: "ECUs answering",
    vin: "VIN",
    calid: "Calibration",
    echo: "cable echo",
    disconnect: "Disconnect",
    trace: "Exchange log",
    none: "—",
  },
  tabs: { codes: "Codes", readiness: "Readiness", live: "Live data" },

  codes: {
    read: "Read codes",
    reading: "Reading…",
    readAt: "Read at",
    mil: "Check Engine lamp",
    milOn: "on",
    milOff: "off",
    stored: "Confirmed codes (mode 03)",
    pending: "Pending codes (mode 07)",
    pendingHint: "A fault seen in this or the last drive, not confirmed yet.",
    none: "No codes",
    freeze: "Freeze frame",
    freezeHint: "Values at the moment the ECU stored the code",
    generic: "generic SAE code",
    manufacturer: "manufacturer code: meaning is in the service manual",
    noTitle: "no description",
    manualLater: "What to check on this engine will come after checking the service manual.",
    ecu: "ECU",
    notRead: "Codes not read yet.",
  },

  readiness: {
    title: "Monitor readiness",
    hint: "Self-tests the ECU runs while driving. Clearing codes or disconnecting the battery resets them; they complete again over a few drives. EVAP is usually the last.",
    continuous: "continuous",
    perDrive: "once per drive",
    complete: "complete",
    incomplete: "not complete",
    unsupported: "none",
    names: {
      misfire: "Misfire",
      fuel: "Fuel system",
      components: "Comprehensive components",
      catalyst: "Catalyst",
      heated_catalyst: "Heated catalyst",
      evap: "Evaporative system (EVAP)",
      secondary_air: "Secondary air",
      ac_refrigerant: "A/C refrigerant",
      o2_sensor: "O2 sensors",
      o2_heater: "O2 sensor heaters",
      egr: "EGR",
    },
    diesel: "The ECU reports a diesel: catalyst and other monitors are not shown.",
    readFirst: "Press Read codes — readiness is read with them.",
  },

  live: {
    start: "Start",
    stop: "Stop",
    record: "Record",
    recordingTo: "Recording",
    mark: "Mark",
    markPlaceholder: "E.g. 2500 rpm",
    choose: "Values",
    all: "all",
    none: "clear",
    rate: "reads/s",
    hint: "Values are read in turn: fast ones (engine speed, O2 sensors, short-term trims, air flow, timing, load, throttle) more often, slow ones (temperatures, long-term trims, fuel system status) less often. The ECU sets the pace: about 5 requests per second in total on ISO 9141-2 (as on the 2003 FX35), more on ISO 14230. Fewer values — faster updates.",
    saved: "Recording saved",
    stopped: "Live data stopped",
    markPlaced: (text, at) => `mark "${text}" — ${at}`,
  },

  fuelStatus: {
    0: "—",
    1: "open loop: engine not warm yet",
    2: "closed loop (O2 feedback)",
    4: "open loop: driving conditions (power / deceleration)",
    8: "open loop: system fault",
    16: "closed loop, but a feedback sensor is faulty",
  },

  params: {
    fuel_sys1: "Fuel system, bank 1",
    fuel_sys2: "Fuel system, bank 2",
    load: "Calculated load",
    ect: "Coolant temperature",
    stft1: "Short-term fuel trim, bank 1",
    ltft1: "Long-term fuel trim, bank 1",
    stft2: "Short-term fuel trim, bank 2",
    ltft2: "Long-term fuel trim, bank 2",
    map: "Intake manifold pressure",
    rpm: "Engine speed",
    speed: "Vehicle speed",
    timing: "Ignition timing advance",
    iat: "Intake air temperature",
    maf: "Mass air flow",
    tps: "Throttle position",
    runtime: "Run time since start",
    mil_distance: "Distance with MIL on",
    evap_purge: "Commanded EVAP purge",
    fuel_level: "Fuel level",
    warmups: "Warm-ups since codes cleared",
    clear_distance: "Distance since codes cleared",
    baro: "Barometric pressure",
    cat_b1s1: "Catalyst temp, bank 1, sensor 1",
    cat_b2s1: "Catalyst temp, bank 2, sensor 1",
    cat_b1s2: "Catalyst temp, bank 1, sensor 2",
    cat_b2s2: "Catalyst temp, bank 2, sensor 2",
    module_voltage: "Control module voltage",
    abs_load: "Absolute load",
    lambda_cmd: "Commanded lambda",
    rel_tps: "Relative throttle position",
    ambient: "Ambient air temperature",
    tps_b: "Throttle position B",
    app_d: "Accelerator pedal D",
    app_e: "Accelerator pedal E",
    throttle_cmd: "Commanded throttle",
  },
  o2: (bank, sensor) => `O2 sensor, bank ${bank}, sensor ${sensor}`,
  o2trim: (bank, sensor) => `O2 trim, bank ${bank}, sensor ${sensor}`,

  recordings: {
    title: "Recordings",
    empty: "No recordings yet. Turn on Record on the Live data tab.",
    openFolder: "Open folder",
    openLogs: "Exchange logs",
    simulated: "demo",
    cutOff: "cut off",
    select: "Choose a recording on the left.",
    started: "Started",
    duration: "Duration",
    source: "Source",
    codesAt: "Codes read",
    hint: "Mouse wheel — zoom, drag — pan, double-click — whole recording.",
    skipped: "unreadable lines",
    pending: "pending",
    bundle: "Pack files for the developer",
    bundleHint:
      "Recordings, exchange logs and the program log in one zip in the \"For the developer\" folder. Nothing is sent anywhere: attach the file to a bug report yourself.",
  },
  units: {},
};

export const dicts: Record<Lang, Dict> = { ru, en, ja };
export const LANGS: { id: Lang; label: string }[] = [
  { id: "ru", label: "RU" },
  { id: "en", label: "EN" },
  { id: "ja", label: "日本語" },
];

const KEY = "shindan.lang";

export function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "ru" || saved === "en" || saved === "ja") return saved;
  } catch {
    // Storage unavailable: fall back to the system language.
  }
  const sys = navigator.language.toLowerCase();
  if (sys.startsWith("ja")) return "ja";
  if (sys.startsWith("ru") || sys.startsWith("uk") || sys.startsWith("be") || sys.startsWith("kk")) return "ru";
  return "en";
}

export function saveLang(l: Lang) {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    // Not saved; the choice still applies now.
  }
}

/// Unit as shown in the current language.
export function unitName(t: Dict, unit: string): string {
  return t.units[unit] ?? unit;
}

/// Display name of a parameter id, including O2 sensors (`o2_b1s2`, `o2trim_b2s1`).
export function paramName(t: Dict, id: string): string {
  const m = /^(o2|o2trim)_b(\d)s(\d)$/.exec(id);
  if (m) return m[1] === "o2" ? t.o2(m[2], m[3]) : t.o2trim(m[2], m[3]);
  return t.params[id] ?? id;
}
