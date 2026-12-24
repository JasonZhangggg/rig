// A laptop's battery on its part page: the charge in a sentence, how long it lasts
// beside it, then a tab with today's story on battery, how much each recent
// sleep used, and the few changes that would stretch it, each through the
// usual review. Desktops have none.

import { useId, useState } from "react";
import { fixSteps, perHourText, sleepCause, sleepMeta, sleepTitle, sleepWhen, type BatterySaver, type BatteryView, type ChargeOffer, type HelperStep, type Part, type PreviewReply, type SleepView, type StepOutcome } from "@rig/core";
import { StepCard } from "../../components/change";
import { Row, Rows } from "../../components/Rows";
import { useActions, useApp, useAppSelector, useMachineWord } from "../../state";
import { OpenButton, OpenCard } from "../../components/InPlace";

/** "66.8 Wh (89%)", the Capacity now row: what a full charge holds now, and that as a share of new. */
export function capacityOf(part: Part) {
  const m = /^([\d.]+) Wh(?: of ([\d.]+) Wh)? \((\d+)%\)$/.exec(part.specs.find(([k]) => k === "Capacity now")?.[1] ?? "");
  return m ? { wh: parseFloat(m[1]), ...(m[2] ? { design: parseFloat(m[2]) } : {}), share: Number(m[3]) } : null;
}

/**
 * Under the battery's sentence, the charge as a bar along all of it, what that holds beside it, and a tick where
 * charging stops when it stops short of full. The sentence says the charge, so a screen reader hears it there, once.
 */
export function ChargeBar({ battery, part }: { battery: BatteryView; part: Part }) {
  if (battery.level == null) return null;
  const level = Math.max(0, Math.min(100, battery.level));
  const full = capacityOf(part)?.wh;
  const stops = battery.charge?.stopsAt;
  return (
    <div className={`mem-bar batt-bar${level <= 15 ? " is-look" : ""}`} aria-hidden="true">
      <span className="batt-track">
        <span className="mem-bar-track"><i style={{ transform: `translateX(${level - 100}%)` }} /></span>
        {stops != null && stops < 100 && <b className="batt-stop" style={{ left: `${stops}%` }} />}
      </span>
      {/* On battery, what's left; on the charger, what it holds of a full charge. */}
      {full != null && (battery.state === "discharging"
        ? <span className="mem-bar-said"><b>{Math.round((full * level) / 100)} Wh</b> left</span>
        : <span className="mem-bar-said"><b>{Math.round((full * level) / 100)}</b> / {Math.round(full)} Wh</span>)}
    </div>
  );
}

/** What a full charge holds now, what it held new, and that as a share. Null when Windows didn't say. */
function wearOf(part: Part) {
  const cap = capacityOf(part);
  if (!cap) return null;
  // When new, as exactly as the share is worked out from, so 66.8 of 74.6 reads as 90% and not as 66.8 of 75.
  return { ...cap, design: cap.design ?? /^(\d+) Wh battery$/.exec(part.name)?.[1] };
}

/** On the battery's Specs tab, how much a full charge holds now against new, as a bar, before its rows. */
export function BatteryHealth({ part }: { part: Part }) {
  const cap = wearOf(part);
  if (!cap) return null;
  const design = cap.design;
  return (
    <section className="batt-health" aria-label="Battery health">
      <p className="batt-health-said">
        Holds <b className="num">{cap.wh} Wh</b>{design && <> of {design} Wh</>}, <b className="num">{cap.share}%</b> of new.
      </p>
      <span className="mem-bar-track" aria-hidden="true"><i style={{ transform: `translateX(${Math.min(100, cap.share) - 100}%)` }} /></span>
    </section>
  );
}

/** The Battery life tab: how worn the battery is, what drained it today, and ways to make it last longer. */
export function BatteryLife({ battery, part }: { battery: BatteryView; part?: Part }) {
  const offer = battery.charge?.offer;
  // Wear is part of how long it lasts, so it's said here too, in a line, and on Specs with its bar.
  const wear = part && wearOf(part);
  return (
    <div className="batt">
      {(wear || battery.story) && (
        <div className="batt-head">
          {wear && <p className="batt-wear">Battery health: a full charge holds <b className="num">{wear.wh} Wh</b>{wear.design && <> of {wear.design} Wh</>}, <b className="num">{wear.share}%</b> of new.</p>}
          {battery.story && <p className="batt-story">{battery.story}</p>}
        </div>
      )}
      <div className="part-cols">
        {battery.sleeps?.length ? <Sleeps sleeps={battery.sleeps} /> : null}
        <section className="card part-card batt-savers" aria-labelledby="batt-savers-h">
          <h2 id="batt-savers-h" className="part-card-h">Make it last longer</h2>
          {battery.savers.length || offer ? (
            <Rows label="Ways to make the battery last longer">
              {battery.savers.map((s, i) => <Saver key={s.id} saver={s} primary={i === 0} />)}
              {offer && <ChargeRow offer={offer} />}
            </Rows>
          ) : <p className="muted batt-none">Nothing to change. The settings Rig can change already go easy on the battery.</p>}
          {(battery.savers.length > 0 || offer?.op) && <p className="faint batt-foot">{offer && !offer.op ? `Each one you review can be undone from Changes.` : "Each one can be undone from Changes."}</p>}
        </section>
      </div>
    </div>
  );
}

function Saver({ saver, primary }: { saver: BatterySaver; primary?: boolean }) {
  const { review } = useActions();
  const [reading, setReading] = useState(false);
  const open = () => { setReading(true); void review(fixSteps(saver.fix), { by: "you", why: saver.title }).finally(() => setReading(false)); };
  return (
    <Row name={saver.title} title={saver.title} meta={saver.meta}
      action={<button className={primary ? "btn primary sm" : "f-link"} type="button" aria-label={`Review: ${saver.title}`} disabled={reading} onClick={open}>{reading ? "Reading settings…" : "Review"}</button>} />
  );
}

/**
 * Stopping charging short of full, for a laptop that sits on the charger at 100%. On a Dell or HP where Rig may, Review
 * opens the firmware step's own card under the row: read first, approved at Windows' prompt, undone from there or from
 * Changes. Anywhere else the maker's own app sets it, and the row asks about it instead.
 */
function ChargeRow({ offer }: { offer: ChargeOffer }) {
  const { ask } = useApp();
  if (!offer.op) {
    return (
      <Row name={offer.title} title={offer.title} meta={offer.meta}
        action={<button className="f-link" type="button" aria-label={`Ask about it: ${offer.title}`} onClick={() => ask(offer.ask, { fresh: true })}>Ask about it</button>} />
    );
  }
  return <ChargeStep offer={offer} step={{ kind: "native", op: offer.op }} />;
}

function ChargeStep({ offer, step }: { offer: ChargeOffer; step: HelperStep }) {
  const { client, toast, ask, refreshChanges } = useActions();
  const pc = useAppSelector((c) => ({ id: c.pc.id, name: c.pc.name }));
  const word = useMachineWord();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so nothing changed. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  const read = () => run("read the setting", async () => {
    if (!client.previewStep) return;
    setOutcome(null);
    setPreview(await client.previewStep(pc.id, step, false));
  });
  const id = useId();
  const review = () => {
    if (open) { setOpen(false); return; }
    if (!client.caps.applyChanges || !client.previewStep || !client.applyStep) { toast(`Changes can only be made in the Rig app on ${pc.name}.`); return; }
    setOpen(true);
    void read();
  };
  return (
    <>
      <Row name={offer.title} title={offer.title} meta={offer.meta}
        action={<OpenButton id={id} className="f-link" open={open} label={open ? offer.title : `Review: ${offer.title}`} onToggle={review}>Review</OpenButton>} />
      {open && (
        <li className="batt-card"><OpenCard id={id}>
          <StepCard step={step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
            onRead={read}
            onApply={() => run("set the charge limit", async () => {
              if (preview?.outcome !== "ready" || !client.applyStep) return;
              const apply = await client.applyStep(pc.id, preview.nonce, { title: offer.title, by: "you", why: "You chose to stop charging short of full, since it's plugged in at 100% most of the time." });
              setOutcome({ apply });
              // Once it's set, the offer leaves the list, so the toast says what happened and where it's undone.
              if (apply.outcome === "applied") toast("Charge limit set. It applies at the next restart, and you can undo it from Changes.");
              await refreshChanges();
            })}
            onUndo={(force) => run("undo it", async () => {
              if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
              setOutcome({ ...outcome, undo: await client.undoStep(pc.id, outcome.apply.undo.id, force) });
              await refreshChanges();
            })}
            onDecline={() => { setOpen(false); setPreview(null); setOutcome(null); }}
            onSteps={() => { setOpen(false); ask(offer.ask, { fresh: true }); }} />
        </OpenCard></li>
      )}
    </>
  );
}

/** The last week's sleeps on battery, newest first: how long, how much each used, and for one that used a lot, what woke it. */
function Sleeps({ sleeps }: { sleeps: SleepView[] }) {
  const now = Date.now();
  return (
    <section className="card part-card batt-sleeps" aria-labelledby="batt-sleeps-h">
      <h2 id="batt-sleeps-h" className="part-card-h">While asleep</h2>
      <Rows label="Recent sleeps on battery" timeline>
        {sleeps.map((s) => <SleepRow key={s.from} sleep={s} now={now} />)}
      </Rows>
    </section>
  );
}

function SleepRow({ sleep: s, now }: { sleep: SleepView; now: number }) {
  const { ask } = useApp();
  const word = useMachineWord();
  const when = sleepWhen(s, now);
  const title = sleepTitle(s);
  const cause = s.heavy ? sleepCause(s, word) : null;
  return (
    <Row name={`${when}, ${title}`} time={when} at={new Date(s.from).toISOString()} mark={s.heavy ? "look" : "dot"}
      title={title} tag={s.heavy && <span className="batt-heavy">Used a lot</span>} meta={sleepMeta(s)}
      details={s.heavy ? (
        <>
          <p>That's {perHourText(s.perHour)}, where under 1% is usual.{cause ? ` ${cause.what}` : ""}</p>
          {cause && <p className="muted">{cause.next}</p>}
          {cause && <button className="f-link batt-ask" type="button" onClick={() => ask(cause.ask, { fresh: true })}>Ask about it</button>}
        </>
      ) : undefined} />
  );
}
