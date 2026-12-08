// The transmission summary under the TCM live data: built from what this run has read.

import type { Dict } from "./i18n";
import { LOCKED_RPM, LOCKUP_KMH, median, RATIO_FLAG, RATIOS, type TcmStats } from "./tcmStats";

export function TcmSummary({ t, s }: { t: Dict; s: TcmStats }) {
  const T = t.tcmSummary;
  const pairs = new Map<string, number[]>();
  for (const x of s.shifts) {
    const k = `${x.from}→${x.to}`;
    const l = pairs.get(k) ?? [];
    if (x.speed !== null) l.push(x.speed);
    pairs.set(k, l);
  }
  const counts = new Map<string, number>();
  for (const x of s.shifts) counts.set(`${x.from}→${x.to}`, (counts.get(`${x.from}→${x.to}`) ?? 0) + 1);
  const up = s.shifts.filter((x) => x.to > x.from).length;
  const locked = s.slip.filter((d) => Math.abs(d) <= LOCKED_RPM).length;
  const slipMed = median(s.slip);
  const tcc = median(s.tccLocked);
  const anyGear = s.gears.some((g) => g.seconds > 0 || g.ratios.length > 0);

  return (
    <div className="tcm-summary">
      <h3>{T.title}</h3>
      {anyGear ? (
        <table className="tests-table">
          <thead>
            <tr>
              <th>{T.gear}</th>
              <th className="num">{T.time}</th>
              <th className="num">{T.measured}</th>
              <th className="num">{T.nominal}</th>
              <th className="num">{T.diff}</th>
            </tr>
          </thead>
          <tbody>
            {RATIOS.map((nom, i) => {
              const g = s.gears[i];
              const m = median(g.ratios);
              const d = m === null ? null : (m - nom) / nom;
              return (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td className="num">{g.seconds > 0 ? `${Math.round(g.seconds)} ${T.s}` : "—"}</td>
                  <td className="num">{m === null ? "—" : `${m.toFixed(3)} (${g.ratios.length})`}</td>
                  <td className="num">
                    {nom.toFixed(3)}
                    {i === 2 ? "*" : ""}
                  </td>
                  <td className={`num ${d !== null && Math.abs(d) > RATIO_FLAG ? "flag" : ""}`}>{d === null ? "—" : `${d >= 0 ? "+" : ""}${(d * 100).toFixed(1)} %`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="empty">{T.noGear}</p>
      )}
      {anyGear && s.gears.every((g) => g.ratios.length === 0) && <p className="warn-text">{T.slow}</p>}
      <p className="fine">{T.ratioNote(RATIO_FLAG * 100)}</p>

      <h4>{T.shifts}</h4>
      {s.shifts.length > 0 ? (
        <p>
          {T.shiftCount(up, s.shifts.length - up)}
          <br />
          {[...counts.entries()].map(([k, n]) => {
            const v = median(pairs.get(k) ?? []);
            return (
              <span key={k} className="shift-pair">
                {T.pair(k, n, v === null ? null : v.toFixed(0))}
              </span>
            );
          })}
        </p>
      ) : (
        <p className="empty">{T.noShifts}</p>
      )}

      <h4>{T.lockup}</h4>
      {s.slip.length >= 5 ? (
        <p>
          {T.lockLine(LOCKUP_KMH, LOCKED_RPM, Math.round((locked / s.slip.length) * 100), slipMed === null ? "—" : slipMed.toFixed(0), s.slip.length)}
          {tcc !== null && (
            <>
              <br />
              {T.tccLine(tcc.toFixed(2))}
            </>
          )}
        </p>
      ) : (
        <p className="empty">{T.noLockup(LOCKUP_KMH)}</p>
      )}

      {s.atf.length > 0 && (
        <p>
          {T.atf(Math.min(...s.atf).toFixed(0), Math.max(...s.atf).toFixed(0))}
        </p>
      )}
      <p className="fine">{T.note}</p>
    </div>
  );
}
