import { useState } from "react";

import { findRuns } from "./accel";
import type { Series } from "./api";
import { analyse, FUEL, IDLE_SPEC, TRIM_FLAG, WARM_C, WARM_PAGE, type Window } from "./analyse";
import { clock } from "./format";
import { FACTOR_MAX, FACTOR_MIN, loadFactor, saveFactor } from "./fuel";
import { paramName, type Dict } from "./i18n";

interface Props {
  t: Dict;
  series: Series[];
  /// The owner's fuel correction factor; kept by the caller when given.
  factor?: number;
  onFactor?(v: number): void;
}

const f1 = (v: number | null) => (v === null ? "—" : v.toFixed(1));
const f0 = (v: number | null) => (v === null ? "—" : v.toFixed(0));
const off = (v: number | null) => v !== null && Math.abs(v) >= TRIM_FLAG;

export function Analysis({ t, series, factor: given, onFactor }: Props) {
  const [own, setOwn] = useState(loadFactor);
  const factor = given ?? own;
  const setFactor = (v: number) => {
    if (!(v >= FACTOR_MIN && v <= FACTOR_MAX)) return;
    if (onFactor) onFactor(v);
    else {
      saveFactor(v);
      setOwn(v);
    }
  };
  const a = analyse(series, factor);
  const runs = findRuns(series.find((s) => s.id === "speed"));
  const A = t.analysis;
  const rows: [string, string, Window][] = [
    [A.idle, A.idleWhen, a.idle],
    [A.rev, A.revWhen, a.rev],
    [A.driving, A.drivingWhen, a.driving],
  ];
  const s = a.idleStats;
  const idleOff = s !== null && Math.abs(s.median - IDLE_SPEC.rpm) > IDLE_SPEC.tolerance;
  return (
    <div className="analysis">
      {a.missing.length > 0 && <p className="warn-text">{A.missing(a.missing.map((id) => paramName(t, id)).join(", "))}</p>}

      <h3>{A.trims}</h3>
      <p className="fine">{A.trimsHint(WARM_C, WARM_PAGE)}</p>
      <table className="tests-table">
        <thead>
          <tr>
            <th>{A.window}</th>
            <th className="num">{A.samples}</th>
            <th className="num">{A.rpm}</th>
            <th className="num">STFT 1</th>
            <th className="num">LTFT 1</th>
            <th className="num">{A.sum} 1</th>
            <th className="num">STFT 2</th>
            <th className="num">LTFT 2</th>
            <th className="num">{A.sum} 2</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, when, w]) => (
            <tr key={name}>
              <td title={when}>
                {name}
                <br />
                <small className="muted">{when}</small>
              </td>
              <td className="num">{w.n > 0 ? `${w.n} · ${Math.round(w.seconds)} ${A.s}` : "—"}</td>
              <td className="num">{f0(w.rpm)}</td>
              <td className="num">{f1(w.stft1)}</td>
              <td className="num">{f1(w.ltft1)}</td>
              <td className={`num ${off(w.total1) ? "flag" : ""}`}>{f1(w.total1)}</td>
              <td className="num">{f1(w.stft2)}</td>
              <td className="num">{f1(w.ltft2)}</td>
              <td className={`num ${off(w.total2) ? "flag" : ""}`}>{f1(w.total2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {a.hints.length > 0 ? (
        <ul className="hints">
          {a.hints.map((h) => (
            <li key={h}>{A.hints[h]}</li>
          ))}
        </ul>
      ) : (
        <p className="empty">{A.notEnough}</p>
      )}
      <p className="fine">{A.hintsNote(TRIM_FLAG)}</p>

      <h3>{A.idleTitle}</h3>
      {s ? (
        <>
          <p>
            <span className={idleOff ? "flag" : ""}>
              {A.idleLine(s.median.toFixed(0), s.p5.toFixed(0), s.p95.toFixed(0), s.min.toFixed(0), s.max.toFixed(0), s.sd.toFixed(0), s.n)}
            </span>
          </p>
          <p className="fine">{A.idleSpec(IDLE_SPEC.rpm, IDLE_SPEC.tolerance, IDLE_SPEC.page)}</p>
        </>
      ) : (
        <p className="empty">{A.idleNone}</p>
      )}

      <h3>{A.warmTitle}</h3>
      {a.warmup ? (
        a.warmup.startedWarm ? (
          <p className="empty">{A.startedWarm(a.warmup.startC.toFixed(0))}</p>
        ) : (
          <p>
            {A.warmLine(
              a.warmup.startC.toFixed(0),
              a.warmup.endC.toFixed(0),
              a.warmup.toWarmMin === null ? null : a.warmup.toWarmMin.toFixed(1),
              a.warmup.ratePerMin === null ? null : a.warmup.ratePerMin.toFixed(1),
              WARM_C,
            )}
          </p>
        )
      ) : (
        <p className="empty">{A.warmNone}</p>
      )}
      <p className="fine">{A.warmNote}</p>

      <h3>{A.fuelTitle}</h3>
      {a.fuel ? (
        <>
          <p>
            {A.fuelIdle(a.fuel.idleLph === null ? null : a.fuel.idleLph.toFixed(2))}
            <br />
            {A.fuelDrive(a.fuel.driveL100 === null ? null : a.fuel.driveL100.toFixed(1), FUEL.minKm)}
            <br />
            {A.fuelTotal(a.fuel.litres.toFixed(2), a.fuel.km.toFixed(1), Math.round(a.fuel.coverage * 100))}
          </p>
          <p className="fine">{A.fuelNote(FUEL.afr, FUEL.densityGperL / 1000)}</p>
        </>
      ) : (
        <p className="empty">{A.fuelNone}</p>
      )}
      <label className="fuel-factor">
        {A.factor}
        <input
          type="number"
          min={FACTOR_MIN}
          max={FACTOR_MAX}
          step={0.01}
          defaultValue={factor.toFixed(2)}
          key={factor}
          onBlur={(e) => setFactor(Number(e.target.value))}
          onKeyDown={(e) => e.key === "Enter" && setFactor(Number((e.target as HTMLInputElement).value))}
        />
      </label>
      <p className="fine">{A.factorNote}</p>

      <h3>{A.accelTitle}</h3>
      {runs.length > 0 ? (
        <table className="tests-table">
          <thead>
            <tr>
              <th>{A.accelRun}</th>
              <th className="num">{A.accelTime}</th>
              <th className="num">{A.accelGap}</th>
              <th className="num">{A.accelAt}</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={`${r.kind}-${r.at}`}>
                <td>{r.kind} {A.kmh}</td>
                <td className="num">{r.time.toFixed(1)} {A.s}</td>
                <td className="num">± {r.gap.toFixed(1)} {A.s}</td>
                <td className="num">{clock(r.at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty">{A.accelNone}</p>
      )}
      <p className="fine">{A.accelNote}</p>
    </div>
  );
}
