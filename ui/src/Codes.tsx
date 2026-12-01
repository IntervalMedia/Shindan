import type { CodesInfo } from "./api";
import { codeKind, codeTitle } from "./dtcTitles";
import { ecuName, formatText, formatValue } from "./format";
import { paramName, unitName, type Dict, type Lang } from "./i18n";

interface Props {
  t: Dict;
  lang: Lang;
  codes: CodesInfo | null;
  reading: boolean;
  onRead(): void;
}

function CodeList({ t, lang, list }: { t: Dict; lang: Lang; list: string[] }) {
  if (list.length === 0) return <p className="empty">{t.codes.none}</p>;
  return (
    <ul className="code-list">
      {list.map((code) => {
        const kind = codeKind(code);
        const { title, group } = codeTitle(code, lang);
        return (
          <li key={code} className="code">
            <span className="code-cell num">{code}</span>
            <div className="code-body">
              <span className="code-name">{title ?? group ?? t.codes.noTitle}</span>
              <small className="muted">
                {kind === "manufacturer" ? t.codes.manufacturer : t.codes.generic}
                {!title && group && kind === "generic" ? ` · ${group}` : ""}
              </small>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function Codes({ t, lang, codes, reading, onRead }: Props) {
  return (
    <div className="panel">
      <div className="panel-bar">
        <button className="primary" onClick={onRead} disabled={reading}>
          {reading ? t.codes.reading : t.codes.read}
        </button>
        {codes && (
          <span className="muted">
            {t.codes.readAt} {codes.readAt}
          </span>
        )}
      </div>
      {!codes ? (
        <p className="empty">{reading ? t.codes.reading : t.codes.notRead}</p>
      ) : (
        codes.ecus.map((e) => (
          <section key={String(e.address)} className="ecu-codes">
            {codes.ecus.length > 1 && (
              <h2 className="label">
                {t.codes.ecu} {ecuName(e.address)}
              </h2>
            )}
            {e.readiness && (
              <p className={`mil ${e.readiness.mil ? "on" : ""}`}>
                <span className="mil-lamp" aria-hidden="true" />
                {t.codes.mil}: <b>{e.readiness.mil ? t.codes.milOn : t.codes.milOff}</b>
              </p>
            )}
            <h3>{t.codes.stored}</h3>
            <CodeList t={t} lang={lang} list={e.stored} />
            <h3>{t.codes.pending}</h3>
            <p className="fine">{t.codes.pendingHint}</p>
            <CodeList t={t} lang={lang} list={e.pending} />
            {e.freeze && (
              <>
                <h3>
                  {t.codes.freeze}
                  {e.freeze.dtc && <span className="tag dark num">{e.freeze.dtc}</span>}
                </h3>
                <p className="fine">{t.codes.freezeHint}</p>
                <table className="values">
                  <tbody>
                    {e.freeze.values.map((v) => (
                      <tr key={v.id}>
                        <td>{paramName(t, v.id)}</td>
                        <td className="num">{formatText(t, v.id, v.value) ?? formatValue(v.id, v.value)}</td>
                        <td className="muted">{unitName(t, v.unit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </section>
        ))
      )}
      {codes && <p className="fine">{t.codes.manualLater}</p>}
    </div>
  );
}
