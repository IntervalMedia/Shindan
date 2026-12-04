# Безопасность · Security · セキュリティ

[Русский](#русский) · [English](#english) · [日本語](#日本語)

## Русский

### Что программа делает и чего не делает

- **Чтение, а стирание — только по команде.** В машину уходят запросы чтения стандарта OBD-II
  (SAE J1979): пробуждение блока, текущие данные, стоп-кадр, коды, информация об автомобиле — и
  запросы чтения Consult II из одобренного списка. Единственное, что меняет блок, — стирание кодов
  (режим 04): только по кнопке и после подтверждения. Бортовых тестов, управления исполнительными
  механизмами и записи в блок в программе нет. Автотест при каждой сборке проверяет каждый байт,
  который уходит в линию.
- **Без интернета.** Программа не обращается в сеть: окну программы запрещены любые внешние адреса,
  а при каждой сборке автоматическая проверка (`scripts/no-network.mjs`) убеждается, что в коде нет
  сетевых вызовов. О вас и о машине никуда ничего не уходит. О новых версиях можно узнавать на GitHub:
  **Watch → Custom → Releases**.
- **Данные.** Записи, журналы обмена и журнал программы хранятся только у вас: `Документы\Shindan\`.
  Телеметрии и аналитики нет.

### Как убедиться, что файл настоящий

Скачивайте программу только со страницы
[Releases](https://github.com/ivan-zhuravlev/Shindan/releases). Каждый `.exe` там собран
GitHub Actions из кода этого репозитория.

1. **Контрольная сумма.** В описании каждого выпуска указан SHA-256 файла. Сверьте его в PowerShell:

   ```powershell
   Get-FileHash ".\Shindan.0.1.0.exe" -Algorithm SHA256
   ```

   Строка `Hash` должна совпасть с указанной в выпуске. Не совпадает — не запускайте.

2. **Подтверждение сборки** (для тех, у кого есть [GitHub CLI](https://cli.github.com/)):

   ```
   gh attestation verify "Shindan.0.1.0.exe" -R ivan-zhuravlev/Shindan
   ```

   Команда подтверждает, что файл собран GitHub из этого репозитория и не менялся после сборки.

Файл пока **не подписан** сертификатом разработчика, поэтому Windows SmartScreen предупреждает при
первом запуске. Запускайте («Подробнее» → «Выполнить в любом случае»), только если контрольная сумма
совпала.

### В машине

Подключайтесь на стоянке. Если нужна запись в движении — пусть за ноутбуком следит пассажир, а не
водитель. Не прокладывайте кабель так, чтобы он мешал педалям.

### Режим Consult II: «чтение» не значит «безопасно»

Стандартные запросы OBD-II по стандарту не должны мешать работе блока. На заводские запросы Nissan
это не распространяется: на эталонном FX35 чтение некоторых номеров параметров перезагружало блок
двигателя (было слышно бензонасос), а однажды на холостых двигатель заглох. Такие номера программа
не отправляет никогда, но полного списка опасных запросов нет ни для одного блока. Поэтому:

- разведка любых блоков — только на месте, с заглушенным двигателем; блоки коробки, ABS и полного
  привода — только когда машина стоит; живых данных этих блоков нет;
- при первом же молчании или неправильном ответе блока программа останавливается, больше ничего не
  отправляет и закрывает связь; подключиться заново можно после того, как выключите зажигание на 10 с;
- живые данные Consult читают только проверенный список номеров и только с блоком, на котором он
  проверен (1CG071);
- по руководству Nissan во время диагностики ABS могут загореться лампы ABS, VDC OFF и SLIP. Если
  лампа не гаснет после выключения и включения зажигания или машина ведёт себя необычно — не ездите,
  пока это не проверит специалист.

### Сообщить об уязвимости

Через вкладку **Security → Report a vulnerability** этого репозитория — сообщение увидит только автор.
Не публикуйте подробности в Issues, пока проблема не исправлена.

## English

### What the program does and does not do

- **Reading; clearing only on command.** The car gets OBD-II read requests (SAE J1979): the
  wake-up, current data, freeze frame, fault codes, vehicle information — and Consult II read
  requests from an approved list. The one thing that changes the ECU is clearing codes (mode 04):
  only on a button press and after a confirmation. There is nothing that runs on-board tests, drives
  actuators or writes to the ECU. An automated test on every build checks every byte that goes out
  on the line.
- **No internet.** The program never goes online: its window may not load anything from outside, and
  every build runs a check (`scripts/no-network.mjs`) that the code has no network calls. Nothing
  about you or the car leaves your computer. To hear about new versions, use **Watch → Custom →
  Releases** on GitHub.
- **Data.** Recordings, exchange logs and the program log stay on your computer: `Documents\Shindan\`. No
  telemetry, no analytics.

### How to check the download

Download only from [Releases](https://github.com/ivan-zhuravlev/Shindan/releases). Every
`.exe` there is built by GitHub Actions from this repository.

1. **Checksum.** Each release lists the file's SHA-256. Compare it in PowerShell:

   ```powershell
   Get-FileHash ".\Shindan.0.1.0.exe" -Algorithm SHA256
   ```

   If `Hash` differs from the release page, do not run the file.

2. **Build attestation** (with [GitHub CLI](https://cli.github.com/)):

   ```
   gh attestation verify "Shindan.0.1.0.exe" -R ivan-zhuravlev/Shindan
   ```

   This confirms the file was built by GitHub from this repository and not changed afterwards.

The file is **not code-signed** yet, so Windows SmartScreen warns on first launch. Choose "More info" →
"Run anyway" only after the checksum matches.

### In the car

Connect while parked. For recordings on the move, let a passenger watch the laptop, not the driver.
Route the cable away from the pedals.

### Consult II mode: "read" does not mean "safe"

Standard OBD-II requests are required not to disturb the ECU. Nissan's own requests are not: on the
reference FX35, reading some parameter numbers restarted the engine ECU (the fuel pump was heard),
and once the engine stalled at idle. The program never sends those, but there is no complete list of
dangerous requests for any ECU. So:

- every probe only with the car parked and the engine off; transmission, ABS and AWD only with the car
  standing; no live data from those ECUs;
- at the first silence or wrong answer the program stops, sends nothing more and closes the
  connection; switch the ignition off for 10 s before connecting again;
- Consult live data reads only a verified list, and only from the ECU it was verified on (1CG071);
- Nissan's manual says ABS diagnosis may light the ABS, VDC OFF and SLIP lamps. If a lamp stays on
  after switching the ignition off and on, or the car behaves oddly, do not drive until a specialist
  has checked it.

### Reporting a vulnerability

Use **Security → Report a vulnerability** in this repository; only the author sees the report. Please
do not post details in Issues until it is fixed.

## 日本語

- **読み取りが基本、消去は指示したときだけ。** 車両には OBD-II（SAE J1979）の読み取り要求と、承認済みリストの
  Consult II 読み取り要求を送ります。ECUを変更するのはコード消去（モード04）だけで、ボタンを押して確認したときに
  限ります。車載テスト・アクチュエーター操作・書き込みの機能はありません。ビルドごとに、送信される全バイトを
  自動テストで確認しています。
- **通信なし。** インターネットには一切接続しません。ウィンドウは外部アドレスを読み込めず、ビルドごとに
  コードにネットワーク呼び出しがないことを自動で確認しています（`scripts/no-network.mjs`）。新しい
  バージョンは GitHub の **Watch → Custom → Releases** で通知を受け取れます。
- **データ。** 記録・通信ログ・プログラムログはすべて `ドキュメント\Shindan\` に保存され、外部へ送られません。
- **ダウンロードの確認。** [Releases](https://github.com/ivan-zhuravlev/Shindan/releases)
  からのみ入手してください。各リリースに記載の SHA-256 を PowerShell の
  `Get-FileHash ".\Shindan.0.1.0.exe" -Algorithm SHA256` で照合できます。GitHub CLI があれば
  `gh attestation verify "Shindan.0.1.0.exe" -R ivan-zhuravlev/Shindan` でビルド元も
  確認できます。ファイルはまだコード署名されていないため、初回起動時に SmartScreen の警告が出ます。
- **車内では。** 接続は停車中に。走行中の記録は同乗者が操作してください。
- **Consult II モード：「読み取り」は「安全」ではありません。** 標準OBD-IIの要求はECUを妨げないことが規格で
  求められていますが、日産独自の要求は別です。基準車のFX35では一部のパラメーター番号の読み取りでエンジンECUが
  再起動し（燃料ポンプの作動音）、アイドリング中にエンストしたこともあります。これらの番号は送信しませんが、
  危険な要求の完全なリストはどのECUにもありません。調査はすべて停車・エンジン停止中のみ。トランスミッション・ABS・
  4WDは停車中のみで、ライブデータはありません。ECUが最初に無応答または不正な応答をした時点で停止し、以後何も
  送らず接続を閉じます。再接続はイグニッションを10秒OFFにしてから。ABS診断中はABS・VDC OFF・SLIPランプが
  点灯することがあります。イグニッションのOFF→ONで消えない場合や挙動がおかしい場合は、専門家の点検まで
  運転しないでください。
- **脆弱性の報告。** このリポジトリの **Security → Report a vulnerability** から非公開で送れます。
