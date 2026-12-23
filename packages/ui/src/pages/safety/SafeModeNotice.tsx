// A one-line notice when Rig opens on a normal start and Windows is still set to start in Safe Mode, as after the person
// turned it on and came back without going through Safe Mode. Its button opens the same card as any Safe Mode step:
// it reads the setting first, needs the typed word, and runs only once approved.

import { useEffect, useRef, useState } from "react";
import { SAFE_MODE_WORDS, type HelperStep, type PreviewReply, type StepOutcome } from "@rig/core";
import { StepCard } from "../../components/change";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { useHere } from "../logs/Recorder";

const OFF: HelperStep = { kind: "native", op: { name: "safeMode", on: false } };

export function SafeModeNotice() {
  const { client } = useActions();
  const here = useHere();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const [next, setNext] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [done, setDone] = useState(false);
  // Asked once per PC as Rig opens, and never while this start is itself Safe Mode, where the helper can't change it.
  useEffect(() => {
    if (!here || !client.safeModeState) return;
    let live = true;
    void client.safeModeState(pcId).then((s) => { if (live) setNext(!!s && s.next === true && !s.now); }).catch(() => {});
    return () => { live = false; };
  }, [here, client, pcId]);
  if (!here || !next || hidden || !client.previewStep || !client.applyStep) return null;
  return (
    <section className="update-notice safe-mode-notice" aria-labelledby="safe-mode-h">
      <div className="update-notice-text">
        <b id="safe-mode-h">{done ? "Windows will start as usual at the next restart." : SAFE_MODE_WORDS.notice}</b>
        {!open && <p>{SAFE_MODE_WORDS.inSafeMode}</p>}
      </div>
      {open && <TurnOff pcId={pcId} onClose={() => setOpen(false)} onDone={() => setDone(true)} />}
      {open && done && <div className="update-notice-actions"><button className="btn ghost sm" type="button" onClick={() => setHidden(true)}>Close</button></div>}
      {!open && (
        <div className="update-notice-actions">
          <button className="btn ghost sm" type="button" onClick={() => setHidden(true)}>Not now</button>
          <button className="btn sm primary" type="button" onClick={() => setOpen(true)}>Turn it off…</button>
        </div>
      )}
    </section>
  );
}

function TurnOff({ pcId, onClose, onDone }: { pcId: string; onClose: () => void; onDone: () => void }) {
  const { client, toast, refreshChanges } = useActions();
  const name = useAppSelector((c) => c.pc.name, Object.is);
  const word = useMachineWord();
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so nothing changed. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  const read = () => run("read how Windows starts", async () => {
    setOutcome(null);
    setPreview(await client.previewStep!(pcId, OFF, false));
  });
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; void read(); } });
  return (
    <StepCard step={OFF} byPerson preview={preview} outcome={outcome} pcName={name} word={word} canApply={client.caps.applyChanges}
      onRead={read}
      onApply={() => run("turn off Safe Mode", async () => {
        if (preview?.outcome !== "ready") return;
        const apply = await client.applyStep!(pcId, preview.nonce, { by: "you", why: "You chose to have Windows start as usual again." });
        setOutcome({ apply });
        if (apply.outcome === "applied") onDone();
        await refreshChanges();
      })}
      onUndo={(force) => run("undo this", async () => {
        if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
        setOutcome({ ...outcome, undo: await client.undoStep(pcId, outcome.apply.undo.id, force) });
        await refreshChanges();
      })}
      onDecline={onClose} onSteps={onClose} />
  );
}
