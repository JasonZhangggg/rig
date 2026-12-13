// Tune: every tool that makes the PC faster or quieter, in one place, with what each change kept from them gained.
// Tune makes no change itself. Each row opens the tool's own review: the startup apps list and the power plan go
// through the review sheet, and each step of the background-apps set through the same card the chat shows.

import { useEffect, useRef, useState } from "react";
import { bootLine, gainedText, helperStep, memoryGbOf, recipeOf, tuneRows, type BootSummary, type KeptTune, type PowerPlanRow, type PreviewReply, type RecipeStep, type StepOutcome, type TryTune, type TuneInput } from "@rig/core";
import { StepCard } from "../components/change";
import { Row, Rows } from "../components/Rows";
import { RollingNumber } from "../components/RollingNumber";
import { netCheckQuestion } from "../components/NetCheck";
import { useActions, useAppSelector, useMachineWord } from "../state";
import { BeforeAfter, canUndoOrRedo, useMeasures } from "./Changes";
import { useHere } from "./logs/Recorder";
import { openFreeSpace } from "./shared";

/** Only what Tune reads, so the page draws again when one of these changes, not with every reading. */
function useTunePC(): { name: string; pc: TuneInput["pc"]; memoryGb?: number; boot?: BootSummary } {
  return useAppSelector((c) => ({
    name: c.pc.name,
    boot: c.pc.settings?.boot,
    memoryGb: memoryGbOf(c.pc),
    pc: {
      kind: c.pc.kind,
      settings: { startup: c.pc.settings?.startup, powerPlans: c.pc.settings?.powerPlans },
      drives: c.pc.drives?.filter((d) => d.system).map(({ system, freeGb, sizeGb }) => ({ system, freeGb, sizeGb })),
    },
  }), (a, b) => JSON.stringify(a) === JSON.stringify(b));
}

export function Tune() {
  const { name, pc, memoryGb, boot } = useTunePC();
  const changes = useAppSelector((c) => c.data.changes, Object.is);
  const measures = useMeasures(changes);
  const { kept, trying, plans } = tuneRows({ pc, changes, measures, memoryGb });
  return (
    <div className="page pg-focus tn-page">
      <div className="page-head">
        <div>
          <h1>Tune</h1>
          <p className="sub">Make {name} faster or quieter. Keep what helps, and undo what doesn't.{boot ? ` ${bootLine(boot)}.` : ""}</p>
        </div>
      </div>
      <div className="tn-main">
        <Kept kept={kept} gb={memoryGb} />
        <Trying trying={trying} name={name} />
        {plans.length > 0 && <PowerPlans plans={plans} />}
        <p className="tn-foot muted">You see every change first, say yes, and can undo it.</p>
      </div>
    </div>
  );
}

function Kept({ kept, gb }: { kept: KeptTune[]; gb?: number }) {
  const word = useMachineWord();
  return (
    <section className="card tn-card" aria-labelledby="tn-kept-h">
      <div className="card-head"><h2 id="tn-kept-h">Kept and what it gained {kept.length > 0 && <span className="faint num">{kept.length}</span>}</h2></div>
      {kept.length ? <Rows>{kept.map((k) => <KeptRow key={k.change.id} k={k} gb={gb} />)}</Rows>
        : <p className="muted tn-empty">Nothing kept yet. Once you make a change below, Rig compares the week before it with the time since and shows here what it gained for your {word}.</p>}
    </section>
  );
}

function KeptRow({ k, gb }: { k: KeptTune; gb?: number }) {
  const { toggleChange, client } = useActions();
  const [busy, setBusy] = useState(false);
  const c = k.change;
  const undo = client.caps.applyChanges && canUndoOrRedo(c);
  return (
    <Row name={c.title} title={c.title} meta={<Gained k={k} gb={gb} />} mark={k.verdict === "heavier" ? "look" : "dot"} markLabel={k.verdict === "heavier" ? "Needs a look: this change made it slower." : undefined}
      action={undo && <button className="btn sm ghost" type="button" aria-label={busy ? undefined : `Undo: ${c.title}`} disabled={busy}
        onClick={() => { setBusy(true); void toggleChange(c.id).finally(() => setBusy(false)); }}>{busy ? "Undoing…" : "Undo"}</button>}
      details={<>
        {c.why && <p className="muted">{c.why}</p>}
        {k.measure && <BeforeAfter m={k.measure} />}
      </>} />
  );
}

/** What a kept change gained, its figures counting up from nothing as the measurement comes in. */
function Gained({ k, gb }: { k: KeptTune; gb?: number }) {
  const m = k.measure;
  if (m?.status !== "done" || k.verdict === "same") return <>{k.gained}</>;
  return <RollingNumber value={m.lines.map((l) => l.after - l.before)}
    format={(ds) => gainedText({ ...m, lines: m.lines.map((l, i) => ({ ...l, after: l.before + ds[i] })) }, gb).gained} />;
}

function Trying({ trying, name }: { trying: TryTune[]; name: string }) {
  const { set, go, client } = useActions();
  const word = useMachineWord();
  const here = useHere();
  const [open, setOpen] = useState<RecipeStep[] | null>(null);
  const canSet = here && client.caps.applyChanges && !!client.previewStep && !!client.applyStep && !!client.undoStep;
  const action = (t: TryTune) => {
    if (t.tool === "startupApps") return <button className="btn sm" type="button" onClick={() => set({ startupApps: true })}>Choose apps</button>;
    if (t.tool === "freeSpace") return <button className="btn sm" type="button" onClick={() => openFreeSpace({ set, go })}>See what to clear</button>;
    if (!canSet) return null;
    return <button className="btn sm" type="button" aria-expanded={!!open} onClick={() => setOpen(open ? null : t.steps!)}>{open ? "Close" : "See what it changes"}</button>;
  };
  const meta = (t: TryTune) => (t.tool === "backgroundApps" && !canSet ? `${t.meta} You can do this from Rig on ${name}.` : t.meta);
  return (
    <section className="card tn-card" aria-labelledby="tn-try-h">
      <div className="card-head"><h2 id="tn-try-h">Worth trying</h2></div>
      <Rows>
        {trying.map((t) => <Row key={t.tool} name={t.title} title={t.title} meta={meta(t)} action={action(t)} />)}
        <Row name="slow or loud" title={`Why is ${name} slow or loud?`} meta="Checks the readings and the busiest apps now. Changes nothing."
          action={<button className="btn sm" type="button" onClick={() => set({ slowLoud: true })}>Check now</button>} />
        <Row name="internet" title={netCheckQuestion(word)} meta="Checks the connection, your router and the internet. Changes nothing."
          action={<button className="btn sm" type="button" onClick={() => set({ netCheck: true })}>Check now</button>} />
      </Rows>
      {open && <BackgroundSet steps={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

/**
 * The steps of Stop background apps not made yet, each on its own card: read as it opens, applied only once approved.
 * Not now puts away just that card; the set closes once none is left.
 */
function BackgroundSet({ steps, onClose }: { steps: RecipeStep[]; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { if (away.size === steps.length) onClose(); }, [away, steps.length, onClose]);
  return (
    <div ref={box} tabIndex={-1} className="tn-set" role="group" aria-label="Stop background apps">
      {steps.map((s, i) => !away.has(s.id) && (
        <SetStep key={s.id} step={s} place={steps.length > 1 ? `${i + 1} of ${steps.length}` : undefined} onClose={() => setAway((a) => new Set(a).add(s.id))} />
      ))}
    </div>
  );
}

function SetStep({ step, place, onClose }: { step: RecipeStep; place?: string; onClose: () => void }) {
  const { client, toast, refreshChanges } = useActions();
  const pc = useAppSelector((s) => ({ id: s.pc.id, name: s.pc.name }));
  const word = useMachineWord();
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const built = helperStep(step);
  const title = `${recipeOf(step.id)!.title} off`;
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so nothing changed. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  const read = () => run("read the current settings", async () => {
    if (typeof built === "string") return;
    setOutcome(null);
    setPreview(await client.previewStep!(pc.id, built, false));
  });
  // Read once, as the card opens: reading changes nothing.
  useEffect(() => { void read(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <StepCard step={step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges} place={place}
      onRead={read}
      onApply={() => run("make this change", async () => {
        if (preview?.outcome !== "ready") return;
        setOutcome({ apply: await client.applyStep!(pc.id, preview.nonce, { title, by: "you", why: "You chose to stop apps running in the background." }) });
        await refreshChanges();
      })}
      onUndo={(force) => run("undo this", async () => {
        if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
        setOutcome({ ...outcome, undo: await client.undoStep(pc.id, outcome.apply.undo.id, force) });
        await refreshChanges();
      })}
      onDecline={onClose} onSteps={onClose} />
  );
}

function PowerPlans({ plans }: { plans: PowerPlanRow[] }) {
  const { review } = useActions();
  const word = useMachineWord();
  const [reading, setReading] = useState<string | null>(null);
  const pick = (p: PowerPlanRow) => {
    setReading(p.guid);
    void review([{ kind: "fix", call: { kind: "power.plan", guid: p.guid } }], { by: "you", why: `You chose the ${p.name} plan on Tune.` }).finally(() => setReading(null));
  };
  return (
    <section className="card tn-card" aria-labelledby="tn-power-h">
      <div className="card-head"><h2 id="tn-power-h">Power plan</h2></div>
      <Rows>
        {plans.map((p) => (
          <Row key={p.guid} name={p.name} title={p.name} meta={p.hint} tag={p.active && <span className="chip ok">In use</span>}
            action={!p.active && <button className="btn sm" type="button" aria-label={`Switch to ${p.name}`} aria-disabled={reading === p.guid || undefined} onClick={() => reading == null && pick(p)}>{reading === p.guid ? "Reading settings…" : "Switch"}</button>} />
        ))}
      </Rows>
      {plans.length === 1 && <p className="muted tn-empty">It's the only plan on this {word}.</p>}
    </section>
  );
}
