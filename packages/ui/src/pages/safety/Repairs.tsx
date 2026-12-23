// Repair Windows, in its sheet on the Safety tab: Windows' own repair tools, one button each, for when Windows Update is
// stuck, the internet won't work or Windows' files are damaged. Each is one of Rig's recipes (packages/core/src/
// shorthands/repair.ts), so the card is the same one the chat shows: it reads first, says it can't be undone, and runs
// only once the word is typed. Under them, for when Windows won't start right, the red restart into recovery options
// with a minute to Cancel.

import { recipeOf } from "@rig/core";
import { OpenButton, OpenCard } from "../../components/InPlace";
import { useMachineWord } from "../../state";
import { RecoveryRestart } from "../chat/FirmwareRestart";
import { SafetyStep, useOpenJob } from "./run";

/** The repair recipes in the order a person would try them, each with when to reach for it, in a few words. `word` is PC or laptop. */
export const REPAIR_BUTTONS: readonly { id: string; button: string; when: (word: string) => string; takes: string }[] = [
  { id: "resetWindowsUpdate", button: "Reset…", when: () => "Updates fail with an error or won't download.", takes: "It takes a minute or two." },
  { id: "resetNetwork", button: "Reset…", when: (word) => `The internet won't work after restarting the router and the ${word}.`, takes: "It takes a minute or two." },
  { id: "repairWindowsStore", button: "Repair…", when: () => "Windows says files are damaged. Run this before Repair system files.", takes: "It can take 10 to 30 minutes." },
  { id: "repairSystemFiles", button: "Repair…", when: () => "Parts of Windows crash or won't open.", takes: "It can take 10 to 30 minutes." },
];

export function Repairs() {
  const word = useMachineWord();
  const [open, setOpen] = useOpenJob("repair");
  return (
    <>
      <p className="sf-say">Use one only for the problem it fixes: none of them can be undone.</p>
      <ul className="sf-list">
        {REPAIR_BUTTONS.map((r) => {
          const title = recipeOf(r.id)!.title;
          return (
            <li key={r.id} className="sf-row">
              <span className="sf-what"><b>{title}</b><span className="faint">{r.when(word)}</span></span>
              <OpenButton id="repairs-card" open={open === r.id} onToggle={() => setOpen(open === r.id ? null : r.id)} label={title}>{r.button}</OpenButton>
              {open === r.id && (
                <OpenCard id="repairs-card" className="sf-card">
                  <SafetyStep id={r.id} topic="repair" step={{ kind: "recipe", id: r.id, params: {} }} title={title} doing={title} takes={r.takes} waits
                    why="You chose to run one of Windows' own repair tools." onClose={() => setOpen(null)} />
                </OpenCard>
              )}
            </li>
          );
        })}
      </ul>
      <h3 className="safety-sub">If Windows won't start right</h3>
      <RecoveryRestart />
      <p className="faint sf-note">It has Startup Repair, System Restore and Safe Mode, from outside Windows. The {word} restarts into it once; the next restart starts Windows as usual.</p>
    </>
  );
}
