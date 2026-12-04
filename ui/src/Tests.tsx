import { useState } from "react";
import { asUiError, backend, type TestsInfo, type UiError } from "./api";
import { codeTitle } from "./dtcTitles";
import { ecuName, hex } from "./format";
import type { Dict, Lang } from "./i18n";
import { manualTest } from "./testTable";

interface Props {
  t: Dict;
  lang: Lang;
  live: boolean;
  /// Kept by the app, so the report can include it.
  info: TestsInfo | null;
  onInfo(i: TestsInfo): void;
  onError(e: UiError | null): void;
}

export function Tests({ t, lang, live, info, onInfo: setInfo, onError }: Props) {
  const [reading, setReading] = useState(false);

  const read = async () => {
    onError(null);
    setReading(true);
    try {
      setInfo(await backend.readTests());
    } catch (e) {
      onError(asUiError(e));
    } finally {
      setReading(false);
    }
  };

  const several = (info?.supported.length ?? 0) > 1;
  return (
    <div className="panel tests">
      <div className="panel-bar">
        <button className="primary" onClick={read} disabled={reading || live}>
          {reading ? t.tests.reading : t.tests.read}
        </button>
        {info && (
          <span className="muted">
            {t.codes.readAt} {info.readAt}
          </span>
        )}
      </div>
      <p className="fine">{t.tests.hint}</p>
      {live && <p className="fine">{t.tests.notWhileLive}</p>}
      {info && info.supported.length === 0 && <p className="empty">{t.tests.none}</p>}
      {info && info.results.length > 0 && (
        <table className="tests-table">
          <thead>
            <tr>
              {several && <th>{t.codes.ecu}</th>}
              <th>{t.tests.test}</th>
              <th>TID / CID</th>
              <th className="num">{t.tests.value}</th>
              <th className="num">{t.tests.limit}</th>
              <th>{t.tests.unit}</th>
              <th>{t.tests.verdict}</th>
            </tr>
          </thead>
          <tbody>
            {info.results.map((r) => {
              const m = manualTest(r.tid, r.cid);
              const empty = r.value === 0 && r.limit === 0;
              const state = empty ? "empty" : r.within ? "within" : "outside";
              const title = m ? codeTitle(m.dtc, lang).title : null;
              return (
                <tr key={`${r.ecu}-${r.tid}-${r.cid}`} className={state}>
                  {several && <td>{ecuName(r.ecu)}</td>}
                  <td>
                    {m ? t.tests.items[m.item] : t.tests.unknown}
                    {m && (
                      <span className="muted" title={title ?? undefined}>
                        {" "}
                        · {m.dtc}
                      </span>
                    )}
                  </td>
                  <td className="num muted">
                    {hex(r.tid)} / {hex(r.cid)}
                  </td>
                  <td className="num">{r.value}</td>
                  <td className="num">
                    {r.min ? "≥ " : "≤ "}
                    {r.limit}
                  </td>
                  <td className="muted">{m?.unit || "—"}</td>
                  <td>
                    <span className={`state ${state}`}>{t.tests[state]}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {info && info.results.length > 0 && <p className="fine">{t.tests.source}</p>}
      {info && (
        <p className="fine">
          <button className="link" onClick={() => backend.openFolder("tests")}>
            {t.tests.saved(info.file)}
          </button>
        </p>
      )}
    </div>
  );
}
