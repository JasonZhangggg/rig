// The one thing about the power supply Rig can't read: the watts on its label. Kept with the Upgrades tab's.
import { useId, useState } from "react";

const SIZES = [450, 550, 650, 750, 850, 1000], LEAST = 200, MOST = 2500;
export function PsuAsk({ onWatts }: { onWatts: (watts: number) => void }) {
  const [text, setText] = useState(""), id = useId(), n = Number(text), ok = n >= LEAST && n <= MOST;
  return (
    <form className="tu-ask" onSubmit={(e) => { e.preventDefault(); if (ok) onWatts(Math.round(n)); }}>
      <label htmlFor={id}>Watts on its label</label>
      <div>
        {SIZES.map((w) => <button key={w} type="button" className="btn" onClick={() => onWatts(w)}>{w}</button>)}
        <input id={id} className="input" inputMode="numeric" autoComplete="off" maxLength={4} placeholder="Other" value={text} onChange={(e) => setText(e.target.value.replace(/\D/g, ""))} />
        {text && <button type="submit" className="btn primary" disabled={!ok}>Save</button>}
      </div>
    </form>
  );
}
