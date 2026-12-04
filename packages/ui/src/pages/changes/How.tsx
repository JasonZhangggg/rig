import { useState } from "react";

const KEY = "rig.changesHow";
const read = () => { try { return localStorage.getItem(KEY) === "hidden"; } catch { return false; } };
const write = (hidden: boolean) => { try { if (hidden) localStorage.setItem(KEY, "hidden"); else localStorage.removeItem(KEY); } catch { /* storage unavailable */ } };

/** Whether "How changes work" is put away on this device, and the way to put it away or bring it back. */
export function useHowChanges() {
  const [hidden, setHidden] = useState(read);
  return { hidden, set: (next: boolean) => { write(next); setHidden(next); } };
}

/** Over the list: how a change goes, in four short steps. The same rules hold for every change Rig makes. Once read it
 *  can be put away, and it stays away on this device until it's asked for again from under the lists. */
export function HowChanges({ onHide }: { onHide: () => void }) {
  return (
    <aside className="ch-how" aria-labelledby="ch-how-h">
      <div className="ch-how-head">
        <h2 id="ch-how-h" className="plain-h">How changes work</h2>
        <button type="button" className="ch-how-x" aria-label="Hide how changes work" onClick={onHide}><svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg></button>
      </div>
      <ol>
        <li>Rig shows the change next to your settings as they are now.</li>
        <li>It waits for your yes before it touches anything.</li>
        <li>It saves your old settings, makes the change, then checks it worked.</li>
        <li>Undo puts the old settings back. When a change can't be undone, Rig says so before you say yes.</li>
      </ol>
    </aside>
  );
}
