// A change the person chose on a page, on the same card the chat shows: read as it opens, applied only once approved,
// and undone from the card. Tune's background apps and the Windows settings page use it, for a recipe or a Store app.

import { useEffect, useState } from "react";
import { helperStep, type HelperStep, type PreviewReply, type RecipeStep, type StepOutcome } from "@rig/core";
import { StepCard } from "./StepCard";
import { useActions, useAppSelector, useMachineWord } from "../../state";

export function RecipeCard({ step, title, why, place, tidy, row, onClose, onChanged }: {
  step: HelperStep | RecipeStep;
  /** The change's title in Changes. */
  title: string;
  /** Why, in Changes: what the person chose and where. */
  why: string;
  place?: string;
  /** In a dialog of its own: the plain summary first, the rest under Technical details. */
  tidy?: boolean;
  /** One of a set: a short row that also says what it does. */
  row?: boolean;
  onClose: () => void;
  /** After it's made or undone, so the page can read again. */
  onChanged?: () => void;
}) {
  const { client, toast, refreshChanges } = useActions();
  const pc = useAppSelector((s) => ({ id: s.pc.id, name: s.pc.name }), (a, b) => a.id === b.id && a.name === b.name);
  const word = useMachineWord();
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const built = helperStep(step);
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so nothing changed. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  const read = () => run("read the current settings", async () => {
    if (typeof built === "string") return;
    setOutcome(null);
    setPreview(await client.previewStep!(pc.id, built, false));
  });
  // Read once, as the card opens: reading changes nothing.
  useEffect(() => { void read(); }, [JSON.stringify(step)]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <StepCard step={step} byPerson rigBuilt={step.kind === "recipe" ? undefined : { title }} preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges} place={place} tidy={tidy} row={row}
      onRead={read}
      onApply={() => run("make this change", async () => {
        if (preview?.outcome !== "ready") return;
        setOutcome({ apply: await client.applyStep!(pc.id, preview.nonce, { title, by: "you", why }) });
        await refreshChanges();
        onChanged?.();
      })}
      onUndo={(force) => run("undo this", async () => {
        if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
        setOutcome({ ...outcome, undo: await client.undoStep(pc.id, outcome.apply.undo.id, force) });
        await refreshChanges();
        onChanged?.();
      })}
      onDecline={onClose} onSteps={onClose} />
  );
}
