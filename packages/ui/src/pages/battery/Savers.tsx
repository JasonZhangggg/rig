// The few changes that would make a laptop's battery last longer, each through the usual review, and stopping charging
// short of full.

import { useId, useState } from "react";
import { fixSteps, type BatterySaver, type BatteryView, type ChargeOffer, type HelperStep, type PreviewReply, type StepOutcome } from "@rig/core";
import { StepCard } from "../../components/change";
import { Row, Rows } from "../../components/Rows";
import { useActions, useApp, useAppSelector, useMachineWord } from "../../state";
import { OpenButton, OpenCard } from "../../components/InPlace";
import { Piece } from "../plainRows";

export function Savers({ battery }: { battery: BatteryView }) {
  const offer = battery.charge?.offer;
  if (!battery.savers.length && !offer) return <Piece title="Make it last longer"><p className="ps-sub">Nothing to change</p></Piece>;
  return (
    <Piece title="Make it last longer" className="batt-savers">
      <Rows label="Ways to make the battery last longer">
        {battery.savers.map((s, i) => <Saver key={s.id} saver={s} primary={i === 0} />)}
        {offer && <ChargeRow offer={offer} />}
      </Rows>
    </Piece>
  );
}

function Saver({ saver, primary }: { saver: BatterySaver; primary?: boolean }) {
  const { review } = useActions();
  const [reading, setReading] = useState(false);
  const open = () => { setReading(true); void review(fixSteps(saver.fix), { by: "you", why: saver.title }).finally(() => setReading(false)); };
  return (
    <Row name={saver.title} title={<span title={saver.meta}>{saver.title}</span>}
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
