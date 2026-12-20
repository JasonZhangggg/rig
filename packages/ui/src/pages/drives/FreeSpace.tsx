import { useEffect, useId, useRef, useState } from "react";
import { freeSpaceWords, freeUpSpace, helperStep, spaceText, type Cleanup, type CleanupRead, type PreviewReply, type StepOutcome, type StorageSenseOffer } from "@rig/core";
import { ListSection, Row, RowFigure, Rows } from "../../components/Rows";
import { numbered } from "../../components/Lede";
import { StepCard } from "../../components/change";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { FREE_SPACE_ID } from "../shared";

type Load = { state: "reading" } | { state: "read"; read: CleanupRead } | { state: "failed"; why: string };

/** Where most of the safe ones are cleared, so the person can tick them together. */
/** How many safe rows show before "Show all". */
const TOP = 3;

const TOGETHER = "Most of these are in Settings > System > Storage > Temporary files, so you can tick them all at once.";

/**
 * What on the PC is safe to clear, how much each frees, and how. Rig reads the sizes but clears none of these itself:
 * each row's Details has the steps in Windows' own tools. The one change it makes is turning on Storage Sense, through
 * its own card: read first, applied only once the person approves, and undone from there or from Changes.
 */
export function FreeSpace() {
  const { client, ask, toast, refreshChanges } = useActions();
  const pc = useAppSelector((c) => ({ id: c.pc.id, name: c.pc.name }));
  const drives = useAppSelector((c) => c.pc.drives, Object.is);
  const [load, setLoad] = useState<Load>({ state: "reading" });
  const [tries, setTries] = useState(0);
  const [lookOpen, setLookOpen] = useState(false);
  const [sense, setSense] = useState(false);
  const lookId = useId();

  useEffect(() => {
    if (!client.cleanupSizes) return;
    let live = true;
    setLoad({ state: "reading" });
    client.cleanupSizes(pc.id)
      .then((read) => live && setLoad({ state: "read", read }))
      .catch((e: unknown) => live && setLoad({ state: "failed", why: e instanceof Error ? e.message : "" }));
    return () => { live = false; };
  }, [client, pc.id, tries]);

  // "Free up space" names the card in every state. It's the heading until there's a total to say; then the total is.
  const head = <h2 id="fs-h" className="fs-label">Free up space</h2>;
  if (!client.cleanupSizes) {
    return (
      <section className="card fs" id={FREE_SPACE_ID} aria-labelledby="fs-h">
        <div className="fs-top"><div className="fs-head">{head}</div></div>
        <p className="fs-note">
          <span className="faint">Rig sees what's safe to clear only in the Rig app on {pc.name}.</span>
          <button className="f-link" type="button" onClick={() => ask(`What can I safely remove to free up space on ${pc.name}?`, { fresh: true })}>Ask Rig</button>
        </p>
      </section>
    );
  }
  if (load.state !== "read") {
    return (
      <section className="card fs" id={FREE_SPACE_ID} aria-labelledby="fs-h" aria-busy={load.state === "reading"}>
        <div className="fs-top"><div className="fs-head">{head}</div></div>
        {load.state === "reading"
          ? <p className="faint fs-note" aria-live="polite">Checking what's safe to clear…</p>
          : (
            <p className="fs-note">
              <span className="faint">{`Rig couldn't read what's safe to clear. ${load.why}`.trim()}</span>
              <button className="f-link" type="button" onClick={() => setTries((n) => n + 1)}>Try again</button>
            </p>
          )}
      </section>
    );
  }

  const plan = freeUpSpace(load.read, drives ?? [], Date.now());
  const words = freeSpaceWords(plan);
  const safe = plan.items.filter((i) => i.safety === "safe");
  const look = plan.items.filter((i) => i.safety === "look");
  return (
    <section className="card fs" id={FREE_SPACE_ID} aria-labelledby="fs-h">
      <div className="fs-top">
        <div className="fs-head"><p id="fs-h" className="fs-label">Free up space</p><h2 className="fs-big">{numbered(words.headline)}</h2></div>
        {plan.storageSense && !sense && <button className="btn primary" type="button" onClick={() => setSense(true)}>Turn on Storage Sense…</button>}
      </div>
      {plan.storageSense && sense && <StorageSense offer={plan.storageSense} pc={pc} onChanged={refreshChanges} toast={toast} onClose={() => setSense(false)} />}
      {safe.length > 0 && (
        <ListSection label="Safe to clear" first={TOP} className="fs-safe"
          after={(all) => all && safe.filter((c) => c.how.steps[0]?.includes("Temporary files")).length > 1 && <p className="faint fs-tip">{TOGETHER}</p>}>
          {safe.map((c) => <CleanupRow key={c.id} c={c} />)}
        </ListSection>
      )}
      {look.length > 0 && (
        <div className="fs-look">
          <button className="f-link fs-look-btn" type="button" aria-expanded={lookOpen} aria-controls={lookId} onClick={() => setLookOpen(!lookOpen)}>
            {`${look.length} bigger ${look.length === 1 ? "thing" : "things"} to check yourself, ${spaceText(plan.lookGb)}`}
          </button>
          <div id={lookId} hidden={!lookOpen}>
            <p className="faint fs-tip">Games you haven't played in months and old downloads. Look before you remove them.</p>
            <Rows label="Look first">{look.map((c) => <CleanupRow key={c.id} c={c} />)}</Rows>
          </div>
        </div>
      )}
    </section>
  );
}

/** What can't be got back once it's cleared: the row says so itself, not only behind Details. */
const NO_UNDO = new Set(["windowsOld", "recycleBin"]);

/** One thing to clear: what it is, what it frees on the right, and the steps behind Details. */
function CleanupRow({ c }: { c: Cleanup }) {
  const game = c.id.startsWith("game:");
  const final = NO_UNDO.has(c.id) && !!c.note;
  return (
    <Row name={c.title} title={c.title} meta={game ? c.what : final ? c.note : undefined}
      tag={final ? <span className="chip warn">No undo</span> : undefined}
      figure={<RowFigure value={`${c.partial ? "At least " : ""}${spaceText(c.gb)}`} word={c.where ? `on ${c.where}` : "to clear"} />}
      details={<>
        {!game && c.what && <p>{c.what}</p>}
        {c.note && !final && <p className="muted">{c.note}</p>}
        <ol className="fs-steps" aria-label={game ? `How to uninstall ${c.title}` : `How to clear ${c.title}`}>
          {c.how.steps.map((s) => <li key={s}>{s}</li>)}
        </ol>
        {c.how.storageSense && <p className="faint">Storage Sense clears these by itself once it's on.</p>}
      </>} />
  );
}

/**
 * The one change Rig makes here: Windows' own Storage Sense, through the same card as any change Rig makes. It reads
 * the setting first, applies only once approved, and Undo puts it back, here or from Changes.
 */
function StorageSense({ offer, pc, onChanged, toast, onClose }: { offer: StorageSenseOffer; pc: { id: string; name: string }; onChanged: () => Promise<void>; toast: (m: string) => void; onClose: () => void }) {
  const { client } = useActions();
  const word = useMachineWord();
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const [steps, setSteps] = useState(false);
  const on = outcome?.apply.outcome === "applied" && outcome.undo?.outcome !== "undone";
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so nothing changed. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  const step = helperStep(offer.step);
  const read = () => run("read the setting", async () => {
    if (!client.previewStep || typeof step === "string") return;
    setOutcome(null);
    setPreview(await client.previewStep(pc.id, step, false));
  });
  // Read once, as the card opens.
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; void read(); } });
  // The button that opened the card is gone, so the keyboard moves to the card's first line, not the top of the window.
  const lead = useRef<HTMLParagraphElement>(null);
  useEffect(() => { lead.current?.focus({ preventScroll: true }); }, []);
  const covers = offer.covers.length ? offer.covers.join(" and ").toLowerCase().replace("recycle bin", "Recycle Bin items older than 30 days") : "temporary files";
  if (steps) {
    return <div className="fs-card"><p className="muted">To do it yourself: open Settings, go to System &gt; Storage, and turn on Storage Sense.</p><button className="f-link" type="button" onClick={onClose}>Close</button></div>;
  }
  return (
    <div className="fs-card">
      <p ref={lead} tabIndex={-1} className={`fs-lead ${on ? "fs-on" : "muted"}`}>{on ? "Storage Sense is on" : `Storage Sense is Windows' own cleaner. It clears ${covers} when the drive runs low.`}</p>
      <StepCard step={offer.step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
        onRead={read}
        onApply={() => run("turn on Storage Sense", async () => {
          if (preview?.outcome !== "ready" || !client.applyStep) return;
          setOutcome({ apply: await client.applyStep(pc.id, preview.nonce, { by: "you", why: "You chose to let Windows free up space by itself." }) });
          await onChanged();
        })}
        onUndo={(force) => run("undo it", async () => {
          if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
          setOutcome({ ...outcome, undo: await client.undoStep(pc.id, outcome.apply.undo.id, force) });
          await onChanged();
        })}
        onDecline={onClose}
        onSteps={() => setSteps(true)} />
    </div>
  );
}
