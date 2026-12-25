// A part's Tuning tab: what's worth a try on these exact parts beside the setting itself, drawn and to be moved. What needs
// nothing is folded under it.
import { useState } from "react";
import { gistOf, isChange, keyOf, runWords, SHUT_WORDS, type Advice, type SheetPart, type TuneRun, type UnitFacts } from "@rig/core";
import { Loading } from "../../components/Loading";
import { useKept } from "../../nav";
import { arrows } from "./draw";
import { Quiet } from "./Quiet";
import { useRuns, type Runs } from "./runs";
import { AdviceStage, RiskMark } from "./Stage";
import { useTuning } from "./useTuning";

/** What's worth opening: first what's under way, last what was kept, both also when Rig's advice about it is gone because it worked. */
export function openable(advice: readonly Advice[], runs: Runs, part?: SheetPart): Advice[] {
  const mine = advice.filter((a) => (!part || a.part === part) && (isChange(a) || a.state === "waiting")), going = runs.runs.filter((r) => !r.kept && (!part || r.advice.part === part));
  const first = going.map((r): Advice => mine.find((a) => keyOf(a) === r.key && isChange(a)) ?? r.advice);
  const kept = runs.runs.filter((r) => r.kept && (!part || r.advice.part === part) && !mine.some((a) => keyOf(a) === r.key)).map((r) => r.advice);
  return [...first, ...mine.filter((a) => !going.some((r) => r.key === keyOf(a))), ...kept];
}
export function TuningTab({ part, unit }: { part: SheetPart; /** The unit the page is about. Another one's advice stays off it. */ unit?: UnitFacts }) {
  const { tuning, reading, events, setPsu } = useTuning(), runs = useRuns();
  const [picked, pick] = useKept<string | null>(`tuning:${part}`, null), [told, tell] = useState("");
  if (reading) return <div className="tu-reading"><Loading>Looking through your log…</Loading></div>;
  const own = tuning.advice.filter((a) => a.part === part && (!a.unit || !unit || part !== "gpu" || a.unit === unit.id)), list = openable(own, runs, part), at = list.find((a) => keyOf(a) === picked) ?? list[0];
  const why = tuning.shut && own.every((a) => a.state !== "try") ? SHUT_WORDS[tuning.shut] : null;
  return (
    <div className="tu">
      {why && <p className="tu-shut">{why}</p>}
      {!list.length && !why && <p className="tu-shut">Nothing to change here.</p>}
      {at && (
        <div className={`tu-bench${list.length === 1 ? " is-one" : ""}`}>
          {list.length > 1 && (
            <div className="tu-list" role="group" aria-label="Worth a try">
              {list.map((a) => <Item key={keyOf(a)} a={a} on={a === at} run={runs.of(keyOf(a))} onPick={() => { pick(keyOf(a)); tell(a.title); }} />)}
            </div>
          )}
          <div className="tu-panel"><AdviceStage a={at} runs={runs} events={events} setPsu={setPsu} /></div>
        </div>
      )}
      <Quiet advice={own} opened={!list.length} />
      <p className="sr-only" role="status">{told}</p>
    </div>
  );
}

function Item({ a, on, run, onPick }: { a: Advice; on: boolean; run?: TuneRun; onPick: () => void }) {
  const gist = isChange(a) ? gistOf(a) : null;
  return (
    <button type="button" aria-pressed={on} className="tu-item" onClick={onPick}>
      <b>{a.title}</b>{run && <em>{runWords(run)}</em>}
      {gist && <span className="tu-to">{gist.now && <>{gist.now}<i aria-hidden="true">→</i><span className="sr-only"> to </span></>}<b>{gist.to}</b></span>}
      <span className="tu-gain">{isChange(a) ? <><span>{arrows(a.gain)}</span>{a.risk !== "none" && <RiskMark risk={a.risk} />}</> : a.state === "waiting" ? a.need : null}</span>
    </button>
  );
}
