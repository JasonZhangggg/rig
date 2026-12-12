// Fix a Windows problem: Windows' own repair tools, one button each, for when Windows Update is stuck, the internet
// won't work or Windows' files are damaged. Each is one of Rig's recipes (packages/core/src/shorthands/repair.ts), so
// the card is the same one the chat shows: it reads first, says it can't be undone, and runs only once the word is
// typed. Self-contained, so another page can show it too.

import { useEffect, useRef, useState } from "react";
import { helperStep, recipeOf, type PreviewReply, type RecipeStep, type StepOutcome } from "@rig/core";
import { StepCard } from "../../components/change";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { useHere } from "../logs/Recorder";

/** The repair recipes in the order a person would try them, each with when to reach for it, in a few words. `word` is PC or laptop. */
export const REPAIR_BUTTONS: readonly { id: string; when: (word: string) => string }[] = [
  { id: "resetWindowsUpdate", when: () => "Updates fail with an error or won't download." },
  { id: "resetNetwork", when: (word) => `The internet won't work after restarting the router and the ${word}.` },
  { id: "repairWindowsStore", when: () => "Windows says files are damaged. Run this before Repair system files." },
  { id: "repairSystemFiles", when: () => "Parts of Windows crash or won't open." },
];

export function Repairs() {
  const { client } = useActions();
  const word = useMachineWord();
  const here = useHere();
  const [open, setOpen] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const last = useRef<string | null>(null);
  // Opening a card moves focus into it; closing it puts focus back on the button that opened it.
  useEffect(() => {
    const at = (id: string, sel: string) => list.current?.querySelector<HTMLElement>(`[data-repair="${id}"] ${sel}`);
    if (open) at(open, "button")?.focus({ preventScroll: true });
    else if (last.current) at(last.current, "button.repairs-open")?.focus({ preventScroll: true });
    last.current = open;
  }, [open]);
  // Only from the Rig app on the PC itself: the website and other PCs on the account can't run these.
  if (!here || !client.previewStep || !client.applyStep) return null;
  return (
    <section className="repairs" aria-labelledby="repairs-h">
      <h2 id="repairs-h" className="mt-h">Fix a Windows problem</h2>
      <p className="faint repairs-note">Windows' own repair tools. Use one only for the problem it fixes: none of them can be undone.</p>
      <ul className="repairs-list" ref={list}>
        {REPAIR_BUTTONS.map((r) => {
          const title = recipeOf(r.id)!.title;
          return (
            <li key={r.id} className="repairs-item" data-repair={r.id}>
              {open === r.id ? <RepairCard id={r.id} title={title} onClose={() => setOpen(null)} /> : (
                <>
                  <span className="repairs-what"><b>{title}</b><span className="faint">{r.when(word)}</span></span>
                  <button type="button" className="btn sm repairs-open" onClick={() => setOpen(r.id)} aria-label={`${title}: see what it does`}>See what it does</button>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RepairCard({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
  const { client, toast, refreshChanges } = useActions();
  const pc = useAppSelector((s) => ({ id: s.pc.id, name: s.pc.name }));
  const word = useMachineWord();
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const step: RecipeStep = { kind: "recipe", id, params: {} };
  const built = helperStep(step);
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so nothing changed. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  return (
    <StepCard step={step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
      onRead={() => run("read what this repair looks at", async () => {
        if (typeof built === "string") return;
        setOutcome(null);
        setPreview(await client.previewStep!(pc.id, built, false));
      })}
      onApply={() => run("run this repair", async () => {
        if (preview?.outcome !== "ready") return;
        setOutcome({ apply: await client.applyStep!(pc.id, preview.nonce, { title, by: "you", why: "You chose to run one of Windows' own repair tools." }) });
        await refreshChanges();
      })}
      onUndo={(force) => run("undo this", async () => {
        if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
        setOutcome({ ...outcome, undo: await client.undoStep(pc.id, outcome.apply.undo.id, force) });
        await refreshChanges();
      })}
      onDecline={onClose} onSteps={onClose} />
  );
}
