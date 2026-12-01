import type { CodesInfo } from "./api";
import { ecuName } from "./format";
import type { Dict } from "./i18n";

interface Props {
  t: Dict;
  codes: CodesInfo | null;
  reading: boolean;
  onRead(): void;
}

export function ReadinessView({ t, codes, reading, onRead }: Props) {
  const ecus = codes?.ecus.filter((e) => e.readiness) ?? [];
  return (
    <div className="panel">
      <div className="panel-bar">
        <button className="primary" onClick={onRead} disabled={reading}>
          {reading ? t.codes.reading : t.codes.read}
        </button>
      </div>
      <p className="fine">{t.readiness.hint}</p>
      {ecus.length === 0 && <p className="empty">{t.readiness.readFirst}</p>}
      {ecus.map((e) => {
        const r = e.readiness;
        if (!r) return null;
        return (
          <section key={String(e.address)}>
            {ecus.length > 1 && (
              <h2 className="label">
                {t.codes.ecu} {ecuName(e.address)}
              </h2>
            )}
            {r.compressionIgnition && <p className="warn-text">{t.readiness.diesel}</p>}
            <table className="monitors">
              <tbody>
                {r.monitors.map((m) => {
                  const state = !m.supported ? "unsupported" : m.complete ? "complete" : "incomplete";
                  return (
                    <tr key={m.id} className={state}>
                      <td>{t.readiness.names[m.id] ?? m.id}</td>
                      <td className="muted">{m.continuous ? t.readiness.continuous : t.readiness.perDrive}</td>
                      <td>
                        <span className={`state ${state}`}>{t.readiness[state]}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        );
      })}
    </div>
  );
}
