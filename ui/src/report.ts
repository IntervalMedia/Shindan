// Workshop report: one self-contained HTML page (no outside files, no network) with what was read
// in this session, for the user to keep, print or save as PDF. Nothing new is read for it.

import type { CodesInfo, ConnectInfo, ParamInfo, Series, TestsInfo } from "./api";
import type { Check } from "./check";
import type { CheckResults } from "./CheckWizard";
import { analyse, IDLE_SPEC, TRIM_FLAG } from "./analyse";
import { codeKind, codeTitle } from "./dtcTitles";
import { ecuName, formatText, formatValue } from "./format";
import { paramName, unitName, type Dict, type Lang } from "./i18n";
import { nissanTitle } from "./nissanCodes";
import { REFERENCE } from "./reference";
import { manualTest } from "./testTable";

export interface ReportInput {
  t: Dict;
  lang: Lang;
  conn: ConnectInfo;
  codes: CodesInfo | null;
  tests: TestsInfo | null;
  params: ParamInfo[];
  /// Current values (only fresh ones) and the session's history.
  latest: Record<string, number>;
  history: Series[];
  /// Why the report was made, e.g. "before clearing codes".
  note?: string;
  /// Results of the car check, when the report is made from it.
  checks?: CheckResults;
}

function checkTable(t: Dict, rows: Check[]): string {
  const C = t.check;
  return `<table>${rows
    .map((c) => {
      const value = c.name === "mil" ? (c.value === "on" ? C.milOn : C.milOff) : c.o2 ? C.o2Value(c.o2.per10.toFixed(1), c.o2.min.toFixed(2), c.o2.max.toFixed(2), c.o2.rate.toFixed(1)) : c.value;
      const ref = c.name === "mil" ? C.milOff : c.name.startsWith("o2") ? C.o2Ref : c.ref;
      const page = c.page || (c.name.startsWith("trim") ? C.ruleOfThumb : "");
      return `<tr><td>${esc(C.names[c.name] ?? c.name)}</td><td class="code">${esc(value)}</td><td>${esc(ref)}</td><td><small>${esc(page)}</small></td><td><b>${esc(C.status[c.status])}</b></td></tr>`;
    })
    .join("")}</table>`;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

function codeRow(t: Dict, lang: Lang, code: string): string {
  const generic = codeTitle(code, lang);
  const nissan = codeKind(code) === "manufacturer" ? nissanTitle(code, lang) : null;
  const title = generic.title ?? nissan?.title ?? generic.group ?? t.codes.noTitle;
  const src = nissan ? t.codes.nissan(nissan.page) : codeKind(code) === "manufacturer" ? t.codes.manufacturer : t.codes.generic;
  return `<tr><td class="code">${esc(code)}</td><td>${esc(title)}<br><small>${esc(src)}</small></td></tr>`;
}

export function reportName(now: Date, suffix = ""): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const d = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}-${p(now.getMinutes())}-${p(now.getSeconds())}`;
  return `${d}${suffix ? ` ${suffix}` : ""}.html`;
}

export function buildReport(r: ReportInput): string {
  const { t, lang, conn } = r;
  const R = t.report;
  const now = new Date();
  const out: string[] = [];
  const h2 = (s: string) => out.push(`<h2>${esc(s)}</h2>`);
  const p = (s: string, cls = "") => out.push(`<p${cls ? ` class="${cls}"` : ""}>${esc(s)}</p>`);

  out.push(`<h1>${esc(R.title)}</h1>`);
  p(`${now.toLocaleString(lang)} · Shindan ${__APP_VERSION__}${conn.simulated ? ` · ${t.demoBanner}` : ""}`, "muted");
  if (r.note) p(r.note, "note");

  h2(R.vehicle);
  const rows: [string, string][] = [
    [t.connected.protocol, `${t.protocols[conn.protocol]} · ${t.connected.keyBytes} ${conn.keyBytes}`],
    [t.connected.ecu, ecuName(conn.ecu)],
    [t.connected.vin, conn.vin ?? t.connected.none],
    [t.connected.calid, conn.calids.join(", ") || t.connected.none],
    ["CVN", conn.cvns.join(", ") || (conn.cvnAdvertised ? t.connected.cvnMissing : t.connected.none)],
  ];
  if (conn.obdStandard !== null) rows.push([t.connected.standard, t.connected.standards[conn.obdStandard] ?? `0x${conn.obdStandard.toString(16)}`]);
  if (conn.o2Sensors) rows.push([t.connected.o2, conn.o2Sensors.join(", ")]);
  out.push(`<table class="kv">${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table>`);

  if (r.checks) {
    h2(t.check.title);
    if (r.checks.codes) {
      out.push(`<h3>${esc(t.check.codesTitle)}</h3>`);
      out.push(checkTable(t, r.checks.codes));
    }
    for (const id of ["idle", "rev2000", "rev2500"] as const) {
      const rows = r.checks.phases[id];
      if (!rows) continue;
      out.push(`<h3>${esc(t.check.phase[id].title)}</h3>`);
      out.push(checkTable(t, rows));
    }
    p(t.check.note, "muted");
  }

  h2(t.tabs.codes);
  if (!r.codes) p(R.notRead, "muted");
  for (const e of r.codes?.ecus ?? []) {
    if ((r.codes?.ecus.length ?? 0) > 1) out.push(`<h3>${esc(t.codes.ecu)} ${esc(ecuName(e.address))}</h3>`);
    if (e.readiness) p(`${t.codes.mil}: ${e.readiness.mil ? t.codes.milOn : t.codes.milOff} · PID 01: ${e.readiness.dtcCount}`);
    for (const [title, list, answered, mode] of [
      [t.codes.stored, e.stored, e.storedAnswered, "03"],
      [t.codes.pending, e.pending, e.pendingAnswered, "07"],
    ] as const) {
      out.push(`<h3>${esc(title)}</h3>`);
      if (!answered) p(t.codes.noAnswer(mode), "warn");
      else if (list.length === 0) p(t.codes.none);
      else out.push(`<table>${list.map((c) => codeRow(t, lang, c)).join("")}</table>`);
    }
    if (e.freeze) {
      out.push(`<h3>${esc(t.codes.freeze)}${e.freeze.dtc ? ` · ${esc(e.freeze.dtc)}` : ""}</h3>`);
      out.push(
        `<table class="kv">${e.freeze.values
          .map((v) => `<tr><th>${esc(paramName(t, v.id))}</th><td class="num">${esc(formatText(t, v.id, v.value) ?? formatValue(v.id, v.value))}</td><td>${esc(unitName(t, v.unit))}</td></tr>`)
          .join("")}</table>`,
      );
    }
    if (e.readiness) {
      out.push(`<h3>${esc(t.readiness.title)}</h3>`);
      out.push(
        `<table class="kv">${e.readiness.monitors
          .map((m) => {
            const state = !m.supported ? "unsupported" : m.complete ? "complete" : "incomplete";
            return `<tr><th>${esc(t.readiness.names[m.id] ?? m.id)}</th><td>${esc(t.readiness[state])}</td></tr>`;
          })
          .join("")}</table>`,
      );
    }
  }

  h2(t.tabs.tests);
  if (!r.tests) p(R.notRead, "muted");
  else if (r.tests.results.length === 0) p(t.tests.none);
  else {
    out.push(
      `<table><tr><th>${esc(t.tests.test)}</th><th>TID/CID</th><th>${esc(t.tests.value)}</th><th>${esc(t.tests.limit)}</th><th>${esc(t.tests.verdict)}</th></tr>${r.tests.results
        .map((x) => {
          const m = manualTest(x.tid, x.cid);
          const state = x.value === 0 && x.limit === 0 ? "empty" : x.within ? "within" : "outside";
          const hx = (n: number) => n.toString(16).toUpperCase().padStart(2, "0");
          return `<tr class="${state}"><td>${esc(m ? `${t.tests.items[m.item]} · ${m.dtc}` : t.tests.unknown)}</td><td class="num">${hx(x.tid)}/${hx(x.cid)}</td><td class="num">${x.value}</td><td class="num">${x.min ? "≥" : "≤"} ${x.limit}${m?.unit ? ` ${esc(m.unit)}` : ""}</td><td>${esc(t.tests[state])}</td></tr>`;
        })
        .join("")}</table>`,
    );
    p(t.tests.source, "muted");
  }

  const values = r.params.filter((x) => r.latest[x.id] !== undefined && !x.id.startsWith("fuel_sys"));
  h2(R.values);
  if (values.length === 0) p(R.noValues, "muted");
  else {
    out.push(
      `<table class="kv">${values
        .map((x) => {
          const ref = REFERENCE[x.id];
          const refText = ref?.idle ? `${t.ref.idle} ${ref.idle[0]}–${ref.idle[1]} (${ref.page})` : ref?.warmAbove !== undefined ? `${t.ref.warm} > ${ref.warmAbove} (${ref.page})` : "";
          return `<tr><th>${esc(paramName(t, x.id))}</th><td class="num">${esc(formatValue(x.id, r.latest[x.id]))}</td><td>${esc(unitName(t, x.unit))}</td><td class="muted">${esc(refText)}</td></tr>`;
        })
        .join("")}</table>`,
    );
  }

  const a = analyse(r.history);
  if (r.history.length > 0) {
    h2(t.analysis.title);
    const A = t.analysis;
    const f = (v: number | null) => (v === null ? "—" : v.toFixed(1));
    out.push(
      `<table><tr><th>${esc(A.window)}</th><th>${esc(A.samples)}</th><th>${esc(A.sum)} 1, %</th><th>${esc(A.sum)} 2, %</th></tr>${(
        [
          [A.idle, a.idle],
          [A.rev, a.rev],
          [A.driving, a.driving],
        ] as const
      )
        .map(([n, w]) => `<tr><td>${esc(n)}</td><td class="num">${w.n}</td><td class="num">${f(w.total1)}</td><td class="num">${f(w.total2)}</td></tr>`)
        .join("")}</table>`,
    );
    for (const h of a.hints) p(A.hints[h]);
    p(A.hintsNote(TRIM_FLAG), "muted");
    if (a.idleStats) {
      const s = a.idleStats;
      p(A.idleLine(s.median.toFixed(0), s.p5.toFixed(0), s.p95.toFixed(0), s.min.toFixed(0), s.max.toFixed(0), s.sd.toFixed(0), s.n));
      p(A.idleSpec(IDLE_SPEC.rpm, IDLE_SPEC.tolerance, IDLE_SPEC.page), "muted");
    }
  }

  p(R.footer, "muted");
  const css = `body{font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#222;max-width:900px;margin:24px auto;padding:0 16px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:22px 0 6px;border-bottom:2px solid #333;padding-bottom:2px}h3{font-size:14px;margin:12px 0 4px}
table{border-collapse:collapse;width:100%;margin:4px 0}th,td{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left;vertical-align:top}
th{font-weight:600}table.kv th{width:34%}.num{text-align:right;font-variant-numeric:tabular-nums}.code{font-weight:700;width:70px}
.muted,small{color:#666}.warn,.outside td:last-child{color:#a01020;font-weight:600}.note{background:#f3eee4;padding:6px 10px}
@media print{body{margin:0}h2{break-after:avoid}tr{break-inside:avoid}}`;
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><title>${esc(R.title)}</title><style>${css}</style></head><body>${out.join("\n")}</body></html>`;
}

/// A recording as CSV, long form: one line per sample, nothing filled in between (UTF-8 with BOM,
/// `;` between fields, `.` in numbers).
export function recordingCsv(t: Dict, series: Series[]): string {
  const lines = ["time_s;parameter;name;value;unit"];
  const all: [number, string][] = [];
  for (const s of series) {
    const name = paramName(t, s.id).replace(/;/g, ",");
    const unit = unitName(t, s.unit).replace(/;/g, ",");
    s.t.forEach((ms, i) => all.push([ms, `${(ms / 1000).toFixed(3)};${s.id};${name};${s.v[i]};${unit}`]));
  }
  all.sort((a, b) => a[0] - b[0]);
  return "﻿" + [...lines, ...all.map((x) => x[1])].join("\r\n") + "\r\n";
}
