import { useState } from "react";
import { Icon } from "../../components/common";

const KEY = "rig.changesHow";
const read = () => { try { return localStorage.getItem(KEY) === "hidden"; } catch { return false; } };
const write = (hidden: boolean) => { try { if (hidden) localStorage.setItem(KEY, "hidden"); else localStorage.removeItem(KEY); } catch { /* storage unavailable */ } };

/** Whether "How changes work" is put away on this device, and the way to put it away or bring it back. */
export function useHowChanges() {
  const [hidden, setHidden] = useState(read);
  return { hidden, set: (next: boolean) => { write(next); setHidden(next); } };
}

/** Each step: a small icon and a quiet label, then one short line. */
const steps: [string, string, string][] = [
  ["You see it first", "Next to your settings as they are now.", "M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5zM10 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z"],
  ["You say yes", "It waits for your yes before it touches anything.", "M4.5 10.5l3.5 3.5 7.5-8"],
  ["Rig checks it", "Your old settings are saved first, and the change is checked after.", "M10 3.5 15.5 5.5v4c0 3.3-2.3 5.8-5.5 7-3.2-1.2-5.5-3.7-5.5-7v-4zM7.8 10l1.5 1.5 3-3"],
  ["You can undo it", "Undo puts them back. If a change can't be undone, Rig says so before you say yes.", "M6 4.5 3 7.5l3 3M3 7.5h8a4.5 4.5 0 0 1 0 9H8"],
];

/** Over the list: how a change goes, as four small cards. The same rules hold for every change Rig makes. Once read it
 *  can be put away, and it stays away on this device until it's asked for again from under the lists. */
export function HowChanges({ onHide }: { onHide: () => void }) {
  return (
    <aside className="ch-how" aria-labelledby="ch-how-h">
      <div className="ch-how-head">
        <h2 id="ch-how-h" className="plain-h">How changes work</h2>
        <button type="button" className="ch-how-x" aria-label="Hide how changes work" onClick={onHide}><svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg></button>
      </div>
      <ol>
        {steps.map(([title, line, d]) => <li key={title}><span className="ch-how-label"><Icon d={d} />{title}</span><span>{line}</span></li>)}
      </ol>
    </aside>
  );
}
