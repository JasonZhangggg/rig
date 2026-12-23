// One of Rig's own steps on its usual card, opened in place from a button on a page (the Sleep and wake tab, the Safety
// tab's backups): it reads as it opens, then waits for the person, and Undo works from the card and from Changes.

import { useEffect, useRef, useState } from "react";
import { helperStep, type HelperStep, type PreviewReply, type RecipeStep, type StepOutcome } from "@rig/core";
import { StepCard } from "./change";
import { useActions, useAppSelector, useMachineWord } from "../state";

export function InlineStep({ step, title, why, own, rigBuilt, onClose, onDone }: {
  step: HelperStep | RecipeStep;
  /** The changes log's title. */
  title: string;
  /** Why, as the changes log keeps it. */
  why: string;
  /** How to do it yourself, for the card's "Show me how instead". */
  own: string;
  /** A command Rig wrote itself (a device's restart), by its card's heading: the card says it's Rig's, not Claude's. */
  rigBuilt?: string;
  onClose: () => void;
  /** After it ran or was undone: the page reads again. */
  onDone?: () => void;
}) {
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
  const read = () => run("read it", async () => {
    if (!client.previewStep || typeof built === "string") return;
    setOutcome(null);
    setPreview(await client.previewStep(pc.id, built, false));
  });
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; void read(); } });
  if (steps) {
    return (
      <div className="inline-own">
        <p className="muted">{own}</p>
        <button className="f-link" type="button" onClick={onClose}>Close</button>
      </div>
    );
  }
  return (
    <StepCard step={step} byPerson {...(rigBuilt ? { rigBuilt: { title: rigBuilt } } : {})} preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
      onRead={read}
      onApply={() => run("do it", async () => {
        if (preview?.outcome !== "ready" || !client.applyStep) return;
        setOutcome({ apply: await client.applyStep(pc.id, preview.nonce, { title, by: "you", why }) });
        await refreshChanges();
        onDone?.();
      })}
      onUndo={(force) => run("undo it", async () => {
        if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
        setOutcome({ ...outcome, undo: await client.undoStep(pc.id, outcome.apply.undo.id, force) });
        await refreshChanges();
        onDone?.();
      })}
      onDecline={onClose}
      onSteps={() => setSteps(true)} />
  );
}
