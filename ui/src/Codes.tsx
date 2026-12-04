import { useState } from "react";

import type { ClearInfo, CodesInfo } from "./api";
import { codeKind, codeTitle } from "./dtcTitles";
import { nissanTitle } from "./nissanCodes";
import { ecuName, formatText, formatValue } from "./format";
import { paramName, unitName, type Dict, type Lang } from "./i18n";

interface Props {
  t: Dict;
  lang: Lang;
  codes: CodesInfo | null;
  reading: boolean;
  onRead(): void;
  live: boolean;
  /// Sends mode 04; called only from the confirmation below.
  onClear(): Promise<ClearInfo | null>;
}

/// Clearing codes: a confirmation that says what goes with them, then what each ECU answered.
function ClearCodes({ t, live, busy, onClear }: { t: Dict; live: boolean; busy: boolean; onClear(): Promise<ClearInfo | null> }) {
  const [asking, setAsking] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [result, setResult] = useState<ClearInfo | null>(null);
  const clear = async () => {
    setClearing(true);
    setResult(await onClear());
    setClearing(false);
    setAsking(false);
  };
  return (
    <>
      {!asking && (
        <button
          className="secondary danger clear-open"
          disabled={busy || live}
          title={live ? t.clear.stopLive : undefined}
          onClick={() => {
            setResult(null);
            setAsking(true);
          }}
        >
          {t.clear.open}
        </button>
      )}
      {asking && (
        <div className="clear-confirm" role="alertdialog" aria-label={t.clear.title}>
          <b>{t.clear.title}</b>
          <p>{t.clear.what}</p>
          <p>{t.clear.how}</p>
          <div className="alarm-buttons">
            <button className="primary danger" onClick={clear} disabled={clearing}>
              {clearing ? t.clear.clearing : t.clear.confirm}
            </button>
            <button className="link" onClick={() => setAsking(false)} disabled={clearing}>
              {t.clear.cancel}
            </button>
          </div>
        </div>
      )}
      {result && (
        <div className="clear-result" role="status">
          {result.ecus.length === 0
            ? t.clear.noAnswer
            : result.ecus.map((e) => (
                <p key={String(e.address)}>
                  {e.refused === null ? t.clear.done(ecuName(e.address)) : t.clear.refused(ecuName(e.address), e.refused)}
                </p>
              ))}
        </div>
      )}
    </>
  );
}

function CodeList({ t, lang, list }: { t: Dict; lang: Lang; list: string[] }) {
  if (list.length === 0) return <p className="empty">{t.codes.none}</p>;
  return (
    <ul className="code-list">
      {list.map((code) => {
        const kind = codeKind(code);
        const generic = codeTitle(code, lang);
        const nissan = kind === "manufacturer" ? nissanTitle(code, lang) : null;
        const title = generic.title ?? nissan?.title ?? null;
        const group = generic.group;
        return (
          <li key={code} className="code">
            <span className="code-cell num">{code}</span>
            <div className="code-body">
              <span className="code-name">{title ?? group ?? t.codes.noTitle}</span>
              <small className="muted">
                {nissan ? t.codes.nissan(nissan.page) : kind === "manufacturer" ? t.codes.manufacturer : t.codes.generic}
                {!title && group && kind === "generic" ? ` · ${group}` : ""}
              </small>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function Codes({ t, lang, codes, reading, onRead, live, onClear }: Props) {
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
        {codes && <ClearCodes t={t} live={live} busy={reading} onClear={onClear} />}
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
            {e.readiness && e.storedAnswered && e.readiness.dtcCount !== e.stored.length && (
              <p className="warn-text">{t.codes.countMismatch(e.readiness.dtcCount, e.stored.length)}</p>
            )}
            <h3>{t.codes.stored}</h3>
            {e.storedAnswered ? <CodeList t={t} lang={lang} list={e.stored} /> : <p className="warn-text">{t.codes.noAnswer("03")}</p>}
            <h3>{t.codes.pending}</h3>
            <p className="fine">{t.codes.pendingHint}</p>
            {e.pendingAnswered ? <CodeList t={t} lang={lang} list={e.pending} /> : <p className="warn-text">{t.codes.noAnswer("07")}</p>}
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
