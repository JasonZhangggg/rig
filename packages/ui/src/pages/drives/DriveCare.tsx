// Check and tidy, in each drive's sheet on Storage: an error scan and an optimize for each of its letters, when Windows
// last optimized it and whether its weekly optimize is on, and for an SSD whether Windows sends it TRIM. Each
// action is Rig's own step (packages/core/src/driveCare.ts), on the same card as any change Rig makes: it reads first,
// runs only once approved, and says when there's nothing to undo. TRIM off gets the trim recipe's card, with its value
// now and its undo. Only in the Rig app on the PC itself: the website and other PCs on the account can't run these.

import { useEffect, useId, useRef, useState } from "react";
import { DRIVE_CARE_WORDS, driveLetters, helperStep, optimizeAction, optimizedChip, optimizeWhy, TRIM_ON, type DriveCareOp, type DriveCareRead, type DriveMap, type HelperStep, type PreviewReply, type RecipeStep, type StepOutcome } from "@rig/core";
import { StepCard } from "../../components/change";
import { Icon } from "../../components/common";
import { ReadFailed, readValue, useRead, type Read } from "../../reads";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { useHere } from "../logs/Recorder";
import { OpenButton, OpenCard } from "../../components/InPlace";
import { Loading } from "../../components/Loading";
import { Facts, type Fact } from "../../components/Lede";
import { Shown, useRunning } from "./StaySheet";

export type DriveCareState = Read<DriveCareRead>;
/**
 * The care read for every drive, read once when the list shows and again after a change from a sheet. Null where drives
 * can't be checked from here, so the sheets leave the area out.
 */
export function useDriveCare(): DriveCareState | null {
  const { client } = useActions();
  const here = useHere();
  const read = useRead<DriveCareRead>("driveCare", here && !!client.previewStep && !!client.applyStep && client.driveCare && ((id) => client.driveCare!(id)));
  return read.state === "off" ? null : read;
}

/** What about how Windows looks after a drive needs a look, in a few words for its row on the page. The sheet says the rest. */
export function careTrouble(d: DriveMap, care: DriveCareRead | null): string | null {
  if (!care || !driveLetters(d).length) return null;
  if (optimizeAction(d.media) === "retrim" && care.trim === "off") return "TRIM is off";
  return care.weekly === "off" ? "Weekly optimize is off" : null;
}

type Open = { letter: string; step: HelperStep | RecipeStep } | null;

const SCAN_ICON = "M8.5 3.5a5 5 0 1 0 0 10a5 5 0 1 0 0-10M12.2 12.2 16 16";
const OPTIMIZE_ICON = "M4 6h12M4 10h8M4 14h4";

/** The area in one drive's sheet: how Windows looks after it, then a scan and an optimize per letter. */
export function DriveCare({ d, care }: { d: DriveMap; care: DriveCareState }) {
  const letters = driveLetters(d);
  const [open, setOpen] = useState<Open>(null);
  const cardId = useId();
  if (!letters.length) return null;
  const read = readValue(care);
  const ssd = optimizeAction(d.media) === "retrim";
  const trimOff = ssd && read?.trim === "off";
  const many = letters.length > 1;
  const close = () => setOpen(null);
  const facts: Fact[] = read ? [
    ...(ssd && read.trim ? [read.trim === "on"
      ? { key: "trim", label: "TRIM", value: "On", note: "Windows keeps it fast" }
      : { key: "trim", label: "TRIM", value: "Off", tone: "look" as const }] : []),
    ...letters.map((l) => {
      const c = optimizedChip(read.last[l]);
      return { key: `opt-${l}`, label: many ? `${l}: last optimized` : "Last optimized", value: read.last[l] ? c.text.replace(/^Optimized /, "").replace(/^./, (x) => x.toUpperCase()) : "Not in Windows' log", tone: c.tone === "look" && ("look" as const) };
    }),
    ...(read.weekly ? [read.weekly === "on" ? { key: "weekly", label: "Optimized every week", value: "On" }
      : { key: "weekly", label: "Optimized every week", value: "Off", tone: "look" as const, note: "Only when you do it yourself" }] : []),
  ] : [];
  return (
    <section className="dc" aria-label={`Check and tidy ${d.model}`}>
      <h3 className="st-h">Check and tidy</h3>
      {care.state === "reading" && <Loading className="dc-line">Checking how Windows looks after it…</Loading>}
      <ReadFailed read={care} what="how Windows looks after it" />
      <Facts className="st-facts" label={`How Windows looks after ${d.model}`} facts={facts} />
      {trimOff && (
        <div className="dc-look">
          <p className="dc-line">Windows isn't telling this SSD which space is free, so it slows down as it fills.</p>
          <OpenButton id={cardId} className="btn primary sm" open={open?.step.kind === "recipe"} onToggle={() => setOpen(open?.step.kind === "recipe" ? null : { letter: "", step: TRIM_ON })}>Turn TRIM back on…</OpenButton>
        </div>
      )}
      {open?.step.kind === "recipe" && <OpenCard id={cardId}><CareCard step={open.step} title="TRIM for SSDs" why="You chose to turn TRIM back on from Storage." onClose={close} onDone={care.again} /></OpenCard>}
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
  // Defragmenting reads and writes the whole drive, which is the last thing a failing one needs.
  const sick = d.media === "hdd" && (d.health.sev === "bad" || d.health.sev === "warn");
  const action = sick ? null : optimizeAction(d.media);
  const op = (a: DriveCareOp["action"]): HelperStep => ({ kind: "native", op: { name: "driveCare", drive: letter, action: a } });
  const nop = open?.kind === "native" ? open.op : null;
  const what = nop?.name === "driveCare" ? nop.action : null;
  const cardId = useId();
  return (
    <div className="dc-letter">
      <div className="dc-acts">
        <OpenButton id={cardId} open={what === "scan"} onToggle={() => (what === "scan" ? onClose() : onOpen(op("scan")))}><Icon d={SCAN_ICON} />{many ? `Scan ${letter}: for errors…` : "Scan for errors…"}</OpenButton>
        {action && <OpenButton id={cardId} open={what === action} onToggle={() => (what === action ? onClose() : onOpen(op(action)))}><Icon d={OPTIMIZE_ICON} />{many ? `Optimize ${letter}:…` : "Optimize…"}</OpenButton>}
      </div>
      {!action && <p className="dc-line faint">{sick ? "Optimizing works a drive hard, so Rig leaves it alone while this one may be failing." : "Rig can't tell whether this is an SSD or a hard drive, so it leaves optimizing to Windows."}</p>}
      {what && (
        <OpenCard id={cardId} className="dc-card">
          {what !== "scan" && <p className="dc-line">{optimizeWhy(what as "retrim" | "defrag")}</p>}
          <CareCard step={open!} title={DRIVE_CARE_WORDS[what].title(letter)} why={what === "scan" ? "You chose to check the drive for errors from Storage." : "You chose to optimize the drive from Storage."} onClose={onClose} onDone={onDone} />
        </OpenCard>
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
  const running = useRunning();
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
    <Shown at={outcome ?? preview}><StepCard step={step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
      onRead={read}
      onApply={() => run("start this", () => running(async () => {
        if (preview?.outcome !== "ready" || !client.applyStep) return;
        setOutcome({ apply: await client.applyStep(pc.id, preview.nonce, { title, by: "you", why }) });
        await refreshChanges();
        onDone();
      }))}
      onUndo={(force) => run("undo it", () => running(async () => {
        if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
        setOutcome({ ...outcome, undo: await client.undoStep(pc.id, outcome.apply.undo.id, force) });
        await refreshChanges();
        onDone();
      }))}
      onDecline={onClose}
      onSteps={() => setSteps(true)} /></Shown>
  );
}
