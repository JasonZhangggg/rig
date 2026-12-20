// Check and tidy, on each drive's row of the storage map: an error scan and an optimize for each of its letters, when
// Windows last optimized it and whether its weekly optimize is on, and for an SSD whether Windows sends it TRIM. Each
// action is Rig's own step (packages/core/src/driveCare.ts), on the same card as any change Rig makes: it reads first,
// runs only once approved, and says when there's nothing to undo. TRIM off gets the trim recipe's card, with its value
// now and its undo. Only in the Rig app on the PC itself: the website and other PCs on the account can't run these.

import { useEffect, useRef, useState } from "react";
import { DRIVE_CARE_WORDS, driveLetters, helperStep, optimizeAction, optimizedChip, optimizedLine, optimizeWhy, TRIM_ON, type DriveCareOp, type DriveCareRead, type DriveMap, type HelperStep, type PreviewReply, type RecipeStep, type StepOutcome } from "@rig/core";
import { StepCard } from "../../components/change";
import { Icon } from "../../components/common";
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

/** One status at a glance: a dot and a few words, amber when it needs a look. `why` is the longer sentence, on hover and for a screen reader. */
type Chip = { key: string; text: string; tone: "ok" | "look" | "quiet"; why: string };
const chipClass = { ok: "chip ok", look: "chip warn", quiet: "chip quiet" } as const;

const SCAN_ICON = "M8.5 3.5a5 5 0 1 0 0 10a5 5 0 1 0 0-10M12.2 12.2 16 16";
const OPTIMIZE_ICON = "M4 6h12M4 10h8M4 14h4";

/** The area on one drive's row: how Windows looks after it as a row of chips, then a scan and an optimize per letter. */
export function DriveCare({ d, care }: { d: DriveMap; care: NonNullable<ReturnType<typeof useDriveCare>> }) {
  const letters = driveLetters(d);
  const [open, setOpen] = useState<Open>(null);
  if (!letters.length) return null;
  const read = care.load.state === "read" ? care.load.read : null;
  const ssd = optimizeAction(d.media) === "retrim";
  const trimOff = ssd && read?.trim === "off";
  const many = letters.length > 1;
  const close = () => setOpen(null);
  const chips: Chip[] = read ? [
    ...(ssd && read.trim ? [read.trim === "on"
      ? { key: "trim", text: "TRIM on", tone: "ok" as const, why: "TRIM is on: Windows tells this SSD which space is free, so it stays fast." }
      : { key: "trim", text: "TRIM off", tone: "look" as const, why: "TRIM is off: Windows isn't telling this SSD which space is free, so it slows down as it fills." }] : []),
    ...letters.map((l) => {
      const c = optimizedChip(read.last[l]);
      return { key: `opt-${l}`, text: many ? `${l}: ${c.text.charAt(0).toLowerCase()}${c.text.slice(1)}` : c.text, tone: c.tone, why: `${many ? `${l}: ` : ""}${optimizedLine(read.last[l])}` };
    }),
    ...(read.weekly ? [read.weekly === "on"
      ? { key: "weekly", text: "Weekly optimize on", tone: "ok" as const, why: "Windows optimizes it every week." }
      : { key: "weekly", text: "Weekly optimize off", tone: "look" as const, why: "Windows' weekly optimize is off, so it's only optimized when you do it." }] : []),
  ] : [];
  return (
    <section className="dc" aria-label={`Check and tidy ${d.model}`}>
      <p className="sm-move-label">Check and tidy</p>
      {care.load.state === "reading" && <p className="faint dc-line" aria-live="polite">Checking how Windows looks after it…</p>}
      {chips.length > 0 && (
        <div className="dc-chips" role="group" aria-label={`How Windows looks after ${d.model}`}>
          {chips.map((c) => <span key={c.key} className={chipClass[c.tone]} title={c.why}><span aria-hidden="true">{c.text}</span><span className="sr-only">{c.why}</span></span>)}
        </div>
      )}
      {trimOff && (
        <div className="dc-look">
          <p className="dc-line">Windows isn't telling this SSD which space is free, so it slows down as it fills.</p>
          {open?.step.kind !== "recipe" && <button type="button" className="btn primary sm" onClick={() => setOpen({ letter: "", step: TRIM_ON })}>Turn TRIM back on…</button>}
        </div>
      )}
      {open?.step.kind === "recipe" && <CareCard step={open.step} title="TRIM for SSDs" why="You chose to turn TRIM back on from the storage map." onClose={close} onDone={care.again} />}
      {letters.map((l) => (
        <Letter key={l} letter={l} d={d} many={many} open={open?.letter === l ? open.step : null}
          onOpen={(step) => setOpen({ letter: l, step })} onClose={close} onDone={care.again} />
      ))}
    </section>
  );
}

function Letter({ letter, d, many, open, onOpen, onClose, onDone }: {
  letter: string; d: DriveMap; many: boolean; open: HelperStep | RecipeStep | null;
  onOpen: (step: HelperStep) => void; onClose: () => void; onDone: () => void;
}) {
  const action = optimizeAction(d.media);
  const op = (a: DriveCareOp["action"]): HelperStep => ({ kind: "native", op: { name: "driveCare", drive: letter, action: a } });
  const nop = open?.kind === "native" ? open.op : null;
  const what = nop?.name === "driveCare" ? nop.action : null;
  return (
    <div className="dc-letter">
      <div className="dc-acts">
        <button type="button" className="btn sm" aria-expanded={what === "scan"} onClick={() => onOpen(op("scan"))}><Icon d={SCAN_ICON} />{many ? `Scan ${letter}: for errors` : "Scan for errors"}</button>
        {action && <button type="button" className="btn sm" aria-expanded={what === action} onClick={() => onOpen(op(action))}><Icon d={OPTIMIZE_ICON} />{many ? `Optimize ${letter}:` : "Optimize"}</button>}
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
