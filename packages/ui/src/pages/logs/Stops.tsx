// The times the PC turned off without shutting down, above the log on the Events page: how many, what Windows wrote down
// and what that means, then what to check, in order, each with the page in Rig that helps (packages/core/src/stops.ts).
// Home's finding opens here. The steps fold away once the finding is marked done, and stay a press away.

import { useMemo, useState } from "react";
import { limitsOf, stopsMatter, stopsView, type PCEvent, type StopStep } from "@rig/core";
import { Fold } from "../../components/Fold";
import { useHistory } from "../../reads";
import { useActions, useAppSelector, useData, useStillPC } from "../../state";
import { isDone, markDone, useDone } from "../overview/done";

export function StopsSummary({ events }: { events: PCEvent[] }) {
  const { ask, go, set } = useActions();
  const pc = useStillPC();
  const { answering } = useData("answering");
  const history = useHistory("30d");
  const limits = useAppSelector((c) => limitsOf(c.pc));
  const found = useAppSelector((c) => c.pc.issues?.find((i) => i.id.startsWith("shutdowns")));
  const view = useMemo(() => stopsView(events, { kind: pc.kind, limits, history: history ?? [] }, Date.now()), [events, history, pc.kind, limits.cpu, limits.gpu, limits.gpuGuess]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = useDone(pc.id), cleared = !!found && isDone(done, found);
  const [open, setOpen] = useState<boolean | null>(null);
  const [step, setStep] = useState<StopStep["id"] | null | undefined>(undefined);
  if (!stopsMatter(view, Date.now())) return null;
  const shown = open ?? !cleared;
  const openStep = (s: StopStep) => {
    const to = s.open!;
    if (to.part) set({ selected: to.part, tab: to.tab ?? "live" });
    go(to.go);
  };
  // A step whose part this PC doesn't have, or Rig doesn't show here, says what to do with no way to a page that isn't there.
  const has = (s: StopStep) => !!s.open && (!s.open.part || !!pc.parts?.[s.open.part]);
  return (
    <section className="cz st" aria-labelledby="st-h">
      <h2 id="st-h" className="cz-head"><span>Sudden shutdowns</span><b>{view.title} in 30 days</b></h2>
      {view.says.map((s) => <p key={s} className="st-says">{s}</p>)}
      <Fold id="st-steps" open={shown}>
        <h3 className="st-what">What to check, in this order</h3>
        <ol className="st-steps">
          {view.steps.map((s) => {
            const on = step === undefined ? s === view.steps[0] : step === s.id;
            return (
              <li key={s.id}>
                {/* One step open at a time, the first to begin with, so the log under them stays near. */}
                <button type="button" className="st-step" aria-expanded={on} aria-controls={`st-${s.id}`} onClick={() => setStep(on ? null : s.id)}>{s.title}</button>
                <Fold id={`st-${s.id}`} open={on}>
                  <p className="muted">{s.detail}</p>
                  {has(s) && <button type="button" className="btn sm" onClick={() => openStep(s)}>{s.open!.label}</button>}
                </Fold>
              </li>
            );
          })}
        </ol>
      </Fold>
      <div className="cz-acts">
        <button type="button" className="f-link" aria-expanded={shown} aria-controls="st-steps" onClick={() => setOpen(!shown)}>{shown ? "Hide the steps" : "What to check"}</button>
        <button type="button" className="f-link" disabled={answering} onClick={() => ask(`${view.title} in the last 30 days. Look at what came before each one and tell me the most likely cause.`, { fresh: true })}>Ask Rig about them</button>
        {found && !cleared && <button type="button" className="f-link" onClick={() => { markDone(pc.id, found.id, undefined, found.at); setOpen(false); }}>Mark done</button>}
        {cleared && <span className="faint">Marked done. Rig says so on Home if it happens again.</span>}
      </div>
    </section>
  );
}
