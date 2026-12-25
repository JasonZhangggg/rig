// The run of one change: back up, set it, test it, then keep it or go back. Each step opens on a press and says what to do
// in short lines. Rig sets nothing itself: the one thing it does here is a change it already has a card for.
import { useEffect, useId, useState, type ReactNode } from "react";
import { again, inBios, nextStep, readBack, retyped, runSteps, settingSteps, startRun, testedSince, typedFor, wentWrong, type AdviceChange, type PCEvent, type ReadBack, type RunStep, type Step, type ToolAt, type TuneRun } from "@rig/core";
import { CopyButton } from "../../components/Copy";
import { ChangeDialog } from "../../components/ChangeDialog";
import { RecipeCard } from "../../components/change";
import { openDetail } from "../../components/DetailSheet";
import { dateText } from "../../dateText";
import { useActions, useAppSelector } from "../../state";
import { BiosRestart } from "../chat/FirmwareRestart";
import { useHere } from "../logs/Recorder";
import { followLink } from "../shared";
import { asText, PhoneCard } from "./PhoneCard";
import type { Runs } from "./runs";
import { useBootedAt } from "./useTuning";

const NAMES: Record<RunStep, string> = { back: "Back up", set: "Set it", test: "Test", keep: "Keep" };
const Tick = () => <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const day = (t: number) => dateText(t, { month: "short", day: "numeric" });

/** `at`: the values on the page now. Missing for a change whose drawing is gone, which goes by what was typed. */
export function Steps({ a, at, run, runs, events }: { a: AdviceChange; at?: ToolAt; run?: TuneRun; runs: Runs; events?: PCEvent[] }) {
  const units = useAppSelector((c) => c.pc.units, Object.is), booted = useBootedAt(), here = useHere(), id = useId();
  const { client, set, go, review } = useActions();
  const steps = runSteps(a), step = run?.step ?? steps[0], reached = run ? (run.kept ? steps.length : steps.indexOf(step)) : -1;
  // Closed until it's pressed, and open where the person was once it has begun.
  const [open, setOpen] = useState<RunStep | null>(run ? step : null), [phone, setPhone] = useState(false), [card, setCard] = useState<Step | null>(null);
  const bios = inBios(a), fresh = !!at || !run, typed = run && (run.step === "test" || run.step === "keep" || !fresh) ? run.typed : typedFor(a, at), todo = run && !fresh ? run.steps : settingSteps(a, at);
  // Moved before it was typed anywhere: what's kept for after the restart moves with it.
  useEffect(() => { if (run && at && (run.step === "back" || run.step === "set") && JSON.stringify(run.typed) !== JSON.stringify(typedFor(a, at))) runs.put(retyped(run, a, at)); }, [a, at, run, runs]);

  const put = (r: TuneRun, show: RunStep | null = r.step) => { runs.put(r); setOpen(show); };
  const from = (k: RunStep): TuneRun => { const now = Date.now(); let r = run ?? startRun(a, at, now, units); while (r.step !== k && steps.indexOf(r.step) < steps.indexOf(k)) r = nextStep(r, now); return r; };
  const on = (k: RunStep) => () => put(nextStep(from(k), Date.now()));
  const back = run && readBack(run, { units }, booted), said: ReadBack | null = (run && testedSince(run, events)) ?? back ?? null;
  const opens = a.opens, change = opens && "change" in opens ? opens : undefined, link = opens && !("change" in opens) ? opens : undefined;
  const test = change?.change.kind === "native" && (change.change.op as { name: string }).name === "memoryTest", ours = change && !test ? change : undefined, mayApply = here && client.caps.applyChanges;
  const openOurs = (c: Step) => (c.kind === "fix" ? void review([c], { by: "you", why: a.title }) : setCard(c));
  const openLink = link && <button type="button" className="btn ghost" onClick={() => followLink(link, { set, go })}>{link.label}</button>;
  const toTest = link?.go === "test" || !!link?.dialog;

  const body: Record<RunStep, () => { lines: readonly string[]; numbered?: boolean; said?: ReadBack | null; acts: ReactNode; under?: ReactNode }> = {
    back: () => ({
      lines: ["Copy files you can't lose.", "Photograph your BIOS settings."],
      acts: <><button type="button" className="btn primary" onClick={on("back")}>Done</button><button type="button" className="btn ghost" onClick={() => { openDetail("safety", "backup"); go("safety"); }}>Open Backup</button></>,
    }),
    set: () => ({
      lines: todo, numbered: true, said: step === "set" ? said : null,
      acts: <>
        {ours && mayApply && <button type="button" className="btn primary" onClick={() => openOurs(ours.change)}>{ours.label}…</button>}
        {bios && <button type="button" className={ours ? "btn" : "btn primary"} aria-haspopup="dialog" onClick={() => setPhone(true)}>For your phone</button>}
        {(!run || step === "set" || step === "back") && <button type="button" className="btn" onClick={on("set")}>I've set it</button>}
        {!bios && !ours && <CopyButton className="btn ghost" text={asText(a, typed, bios)} />}
        {link && !toTest && openLink}
      </>,
      under: bios && here && <BiosRestart say={(name) => `Rig can restart ${name} into it.`} />,
    }),
    test: () => ({
      lines: a.test, numbered: true, said: step === "test" ? said : null,
      acts: <>
        {test && mayApply && <button type="button" className="btn" aria-haspopup="dialog" onClick={() => setCard(change!.change)}>Test memory…</button>}
        {link && toTest && openLink}
        {step === "test" && run && !run.failed && <><button type="button" className="btn" onClick={() => put(wentWrong(run, Date.now()))}>It failed</button><button type="button" className="btn primary" onClick={on("test")}>It passed</button></>}
      </>,
    }),
    // The way back is the one from when it was set: by now Rig may read the new value and advise something else.
    keep: () => (run?.failed ? { lines: run.advice.undo, numbered: true, acts: <button type="button" className="btn primary" onClick={() => { runs.drop(run.key); setOpen(null); }}>It's back</button> }
      : { lines: [...(run?.kept ? [`Kept since ${day(run.kept)}.`] : []), `To undo: ${(run?.advice ?? a).undo[0]}`], acts: run && (step === "keep" || run.kept) && <><button type="button" className="btn" onClick={() => put(wentWrong(run, Date.now()))}>Go back</button>{run.kept ? a.tool && a.tool.kind !== "follow" && <button type="button" className="btn" onClick={() => put(again(run, Date.now()))}>Change it</button> : <button type="button" className="btn primary" onClick={on("keep")}>Keep it</button>}</> }),
  };
  const shown = open && steps.includes(open) ? body[open]() : null, List = shown?.numbered ? "ol" : "ul";
  return (
    <div className="tu-run">
      <ol className="tu-steps">
        {steps.map((k, i) => {
          const done = i < reached, now = i === reached && !!run;
          return <li key={k}><button type="button" aria-expanded={open === k} aria-controls={id} aria-current={now ? "step" : undefined} className={done ? "is-done" : now ? "is-at" : undefined} onClick={() => setOpen(open === k ? null : k)}><i>{done ? <Tick /> : i + 1}</i><span>{k === "keep" && run?.failed ? "Go back" : NAMES[k]}{done && <span className="sr-only">, done</span>}</span></button></li>;
        })}
      </ol>
      <div id={id} className="tu-step" hidden={!shown}>
        {shown && <>
          {shown.said && <p className={`tu-said${shown.said.took === false ? " is-look" : ""}`} role="status">{shown.said.took !== false && <Tick />}{shown.said.say}</p>}
          <List className="tu-lines">{shown.lines.map((l) => <li key={l}>{l}</li>)}</List>
          <div className="tu-acts">{shown.acts}</div>
          {shown.under}
        </>}
      </div>
      {phone && <PhoneCard a={a} typed={typed} bios={bios} onClose={() => setPhone(false)} />}
      {card && <StepDialog title={change!.label} step={card} why={a.title} onClose={() => setCard(null)} />}
    </div>
  );
}

/** One of Rig's own cards, over the page: the same one its own place shows. */
function StepDialog({ title, step, why, onClose }: { title: string; step: Step; why: string; onClose: () => void }) {
  if (step.kind !== "native" && step.kind !== "recipe") return null;
  return <ChangeDialog label="Tuning" title={title} onClose={onClose}><RecipeCard step={step} title={title} why={`You chose ${why} on Tuning.`} onClose={onClose} /></ChangeDialog>;
}
