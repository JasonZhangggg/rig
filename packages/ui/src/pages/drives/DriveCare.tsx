// Check and tidy, on each drive's row of the storage map: an error scan and an optimize for each of its letters, when
// Windows last optimized it and whether its weekly optimize is on, and for an SSD whether Windows sends it TRIM. Each
// action is Rig's own step (packages/core/src/driveCare.ts), on the same card as any change Rig makes: it reads first,
// runs only once approved, and says when there's nothing to undo. TRIM off gets the trim recipe's card, with its value
// now and its undo. Only in the Rig app on the PC itself: the website and other PCs on the account can't run these.

import { useEffect, useRef, useState } from "react";
import { DRIVE_CARE_WORDS, driveLetters, helperStep, optimizeAction, optimizedLine, optimizeWhy, TRIM_ON, type DriveCareOp, type DriveCareRead, type DriveMap, type HelperStep, type PreviewReply, type RecipeStep, type StepOutcome } from "@rig/core";
import { StepCard } from "../../components/change";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { useHere } from "../logs/Recorder";

export type CareLoad = { state: "reading" } | { state: "read"; read: DriveCareRead } | { state: "failed" };

/**
 * The care read for every drive row, read once when the list shows and again after a change from a row. Null where
 * drives can't be checked from here, so the rows leave the area out.
 */
export function useDriveCare(): { load: CareLoad; again: () => void } | null {
  const { client } = useActions();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const here = useHere();
  const [load, setLoad] = useState<CareLoad>({ state: "reading" });
  const [tries, setTries] = useState(0);
  const can = here && !!client.driveCare && !!client.previewStep && !!client.applyStep;
  useEffect(() => {
    if (!can) return;
    let live = true;
    client.driveCare!(pcId)
      .then((read) => live && setLoad({ state: "read", read }))
      .catch(() => live && setLoad({ state: "failed" }));
    return () => { live = false; };
  }, [can, client, pcId, tries]);
  return can ? { load, again: () => setTries((n) => n + 1) } : null;
}

type Open = { letter: string; step: HelperStep | RecipeStep } | null;

/** The area on one drive's row. */
export function DriveCare({ d, care }: { d: DriveMap; care: NonNullable<ReturnType<typeof useDriveCare>> }) {
  const letters = driveLetters(d);
  const [open, setOpen] = useState<Open>(null);
  if (!letters.length) return null;
  const read = care.load.state === "read" ? care.load.read : null;
  const ssd = optimizeAction(d.media) === "retrim";
  const trimOff = ssd && read?.trim === "off";
  const close = () => setOpen(null);
  return (
    <section className="dc" aria-label={`Check and tidy ${d.model}`}>
      <p className="sm-move-label">Check and tidy</p>
      {care.load.state === "reading" && <p className="faint dc-line" aria-live="polite">Checking how Windows looks after it…</p>}
      {ssd && read?.trim === "on" && <p className="dc-line">TRIM is on: Windows tells this SSD which space is free, so it stays fast.</p>}
      {trimOff && (
        <p className="dc-line dc-look">
          <span>TRIM is off: Windows isn't telling this SSD which space is free, so it slows down as it fills.</span>
          {open?.step.kind !== "recipe" && <button type="button" className="f-link" onClick={() => setOpen({ letter: "", step: TRIM_ON })}>Turn TRIM back on…</button>}
        </p>
      )}
      {open?.step.kind === "recipe" && <CareCard step={open.step} title="TRIM for SSDs" why="You chose to turn TRIM back on from the storage map." onClose={close} onDone={care.again} />}
      {letters.map((l) => (
        <Letter key={l} letter={l} d={d} read={read} many={letters.length > 1} open={open?.letter === l ? open.step : null}
          onOpen={(step) => setOpen({ letter: l, step })} onClose={close} onDone={care.again} />
      ))}
    </section>
  );
}

function Letter({ letter, d, read, many, open, onOpen, onClose, onDone }: {
  letter: string; d: DriveMap; read: DriveCareRead | null; many: boolean; open: HelperStep | RecipeStep | null;
  onOpen: (step: HelperStep) => void; onClose: () => void; onDone: () => void;
}) {
  const action = optimizeAction(d.media);
  const op = (a: DriveCareOp["action"]): HelperStep => ({ kind: "native", op: { name: "driveCare", drive: letter, action: a } });
  const last = read ? optimizedLine(read.last[letter]) : null;
  const weekly = read?.weekly === "on" ? "Windows optimizes it every week." : read?.weekly === "off" ? "Windows' weekly optimize is off." : null;
  const nop = open?.kind === "native" ? open.op : null;
  const what = nop?.name === "driveCare" ? nop.action : null;
  return (
    <div className="dc-letter">
      {(last || weekly) && <p className="dc-line faint">{many && <b className="dc-l">{letter}: </b>}{[last, weekly].filter(Boolean).join(" ")}</p>}
      <div className="dc-acts">
        <button type="button" className="btn sm" aria-expanded={what === "scan"} onClick={() => onOpen(op("scan"))}>{many ? `Scan ${letter}: for errors` : "Scan for errors"}</button>
        {action && <button type="button" className="btn sm" aria-expanded={what === action} onClick={() => onOpen(op(action))}>{many ? `Optimize ${letter}:` : "Optimize"}</button>}
      </div>
      {!action && <p className="dc-line faint">Rig can't tell whether this is an SSD or a hard drive, so it leaves optimizing to Windows.</p>}
      {what && (
        <div className="dc-card">
          {what !== "scan" && <p className="dc-line">{optimizeWhy(what as "retrim" | "defrag")}</p>}
          <CareCard step={open!} title={DRIVE_CARE_WORDS[what].title(letter)} why={what === "scan" ? "You chose to check the drive for errors from the storage map." : "You chose to optimize the drive from the storage map."} onClose={onClose} onDone={onDone} />
        </div>
      )}
    </div>
  );
}

/** The step's card: it reads as it opens, then waits for the person, like Storage Sense on Free up space. */
function CareCard({ step, title, why, onClose, onDone }: { step: HelperStep | RecipeStep; title: string; why: string; onClose: () => void; onDone: () => void }) {
  const { client, toast, refreshChanges } = useActions();
  const pc = useAppSelector((s) => ({ id: s.pc.id, name: s.pc.name }));
  const word = useMachineWord();
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const [steps, setSteps] = useState(false);
  const built = helperStep(step);
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so nothing changed. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  const read = () => run("read the drive", async () => {
    if (!client.previewStep || typeof built === "string") return;
    setOutcome(null);
    setPreview(await client.previewStep(pc.id, built, false));
  });
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; void read(); } });
  if (steps) {
    return (
      <div className="dc-own">
        <p className="muted">To do it yourself: open File Explorer, right-click the drive, choose Properties, then Tools. Check looks for errors; Optimize retrims an SSD or defragments a hard drive.</p>
        <button className="f-link" type="button" onClick={onClose}>Close</button>
      </div>
    );
  }
  return (
    <StepCard step={step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
      onRead={read}
      onApply={() => run("start this", async () => {
        if (preview?.outcome !== "ready" || !client.applyStep) return;
        setOutcome({ apply: await client.applyStep(pc.id, preview.nonce, { title, by: "you", why }) });
        await refreshChanges();
        onDone();
      })}
      onUndo={(force) => run("undo it", async () => {
        if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
        setOutcome({ ...outcome, undo: await client.undoStep(pc.id, outcome.apply.undo.id, force) });
        await refreshChanges();
        onDone();
      })}
      onDecline={onClose}
      onSteps={() => setSteps(true)} />
  );
}
