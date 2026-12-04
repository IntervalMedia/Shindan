import type { CycleState } from "./driveCycle";
import { TARGET } from "./driveCycle";
import type { Dict } from "./i18n";

interface Props {
  t: Dict;
  state: CycleState;
  /// Speed, coolant and engine speed are among the live values.
  canWatch: boolean;
  onReset(): void;
}

type Mark = "done" | "part" | "todo" | "broken";

export function DriveCycleView({ t, state: s, canWatch, onReset }: Props) {
  const D = t.cycle;
  const coldOk = s.startEct !== null && s.startEct >= TARGET.coldMinC && s.startEct <= TARGET.coldMaxC;
  const steps: { mark: Mark; title: string; detail: string; tests: string }[] = [
    {
      mark: s.startEct === null ? "todo" : !coldOk || s.movedCold ? "broken" : s.warmedAtIdle ? "done" : "part",
      title: D.cold(TARGET.coldMinC, TARGET.coldMaxC, TARGET.warmC),
      detail:
        s.startEct === null
          ? D.notSeen
          : !coldOk
            ? D.notCold(s.startEct.toFixed(0))
            : s.movedCold
              ? D.movedCold
              : D.startedAt(s.startEct.toFixed(0)),
      tests: D.coldTests,
    },
    {
      mark: s.kickStage === 3 ? "done" : s.kickStage > 0 ? "part" : "todo",
      title: D.kick,
      detail: D.kickStage[s.kickStage],
      tests: "",
    },
    {
      mark: s.steadyMin >= TARGET.steadyMin ? "done" : s.steadyMin > 0.1 ? "part" : "todo",
      title: D.steady(TARGET.steadyMin),
      detail: D.minutes(s.steadyMin.toFixed(1)),
      tests: D.steadyTests,
    },
    {
      mark: s.cycles >= TARGET.cycles ? "done" : s.cycles > 0 ? "part" : "todo",
      title: D.stopGo(TARGET.cycles),
      detail: D.count(s.cycles, TARGET.cycles),
      tests: D.stopGoTests,
    },
    {
      mark: s.lateMin >= TARGET.lateMin ? "done" : s.lateMin > 0.1 ? "part" : "todo",
      title: D.late(TARGET.lateAfterMin, TARGET.lateMin),
      detail: D.lateDetail(s.runMin.toFixed(0), s.lateMin.toFixed(1)),
      tests: D.lateTests,
    },
    { mark: "todo", title: D.finish, detail: "", tests: "" },
  ];
  return (
    <section className="cycle">
      <h2 className="label">{D.title}</h2>
      <p className="fine">{D.hint}</p>
      <p className="warn-text">{D.safety}</p>
      {!canWatch && <p className="fine">{D.needLive}</p>}
      <ol className="cycle-steps">
        {steps.map((x, i) => (
          <li key={i} className={x.mark}>
            <span className={`state ${x.mark}`}>{D.marks[x.mark]}</span>
            <div>
              <b>{x.title}</b>
              {x.detail && <div className="muted">{x.detail}</div>}
              {x.tests && <small className="muted">{x.tests}</small>}
            </div>
          </li>
        ))}
      </ol>
      <p className="fine">
        {D.source}{" "}
        <button className="link" onClick={onReset}>
          {D.reset}
        </button>
      </p>
    </section>
  );
}
