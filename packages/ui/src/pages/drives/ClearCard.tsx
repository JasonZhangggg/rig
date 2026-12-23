// One of Rig's own cards for a step the storage map offers: Windows' own cleanup, emptying the Recycle Bin, or sending
// picked files there. It reads as it opens, applies only once the person approves, and Undo (where there is one) runs
// from here or from Changes, like every change Rig makes.

import { useEffect, useRef, useState } from "react";
import { type ApplyReply, type HelperStep, type PreviewReply, type StepOutcome } from "@rig/core";
import { StepCard } from "../../components/change";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { Shown, useRunning } from "./StaySheet";

export interface ClearCardProps {
  step: HelperStep;
  /** Why, in the changes log: the person's own choice from this page. */
  why: string;
  /** Steps to do it in Windows instead, when the person asks for them. */
  steps: string[];
  /** After it ran, or was undone: the page reads what changed. */
  onDone: (apply: ApplyReply) => void;
  onClose: () => void;
}

export function ClearCard({ step, why, steps, onDone, onClose }: ClearCardProps) {
  const { client, toast, refreshChanges } = useActions();
  const pc = useAppSelector((s) => ({ id: s.pc.id, name: s.pc.name }));
  const word = useMachineWord();
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const [own, setOwn] = useState(false);
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so nothing changed. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  const running = useRunning();
  const read = () => run("read what this changes", async () => {
    if (!client.previewStep) return;
    setOutcome(null);
    setPreview(await client.previewStep(pc.id, step, false));
  });
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; void read(); } });
  if (own) {
    return (
      <div className="mr-steps">
        <p className="mr-steps-head">To do it yourself</p>
        <ol className="fs-steps" aria-label="To do it yourself">{steps.map((s) => <li key={s}>{s}</li>)}</ol>
        <button className="f-link" type="button" onClick={onClose}>Close</button>
      </div>
    );
  }
  return (
    <Shown at={outcome ?? preview}><StepCard step={step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
      onRead={read}
      onApply={() => run("make this change", () => running(async () => {
        if (preview?.outcome !== "ready" || !client.applyStep) return;
        const apply = await client.applyStep(pc.id, preview.nonce, { by: "you", why });
        setOutcome({ apply });
        await refreshChanges();
        onDone(apply);
      }))}
      onUndo={(force) => run("put it back", () => running(async () => {
        if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
        const undo = await client.undoStep(pc.id, outcome.apply.undo.id, force);
        setOutcome({ ...outcome, undo });
        await refreshChanges();
        onDone(outcome.apply);
      }))}
      onDecline={onClose}
      onSteps={() => setOwn(true)} /></Shown>
  );
}
