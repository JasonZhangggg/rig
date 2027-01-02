// The memory timings in use, which Rig can't read: the person types what CPU-Z's Memory tab or the BIOS shows. Kept with the
// sticks and the speed they were typed for, so new sticks or another speed ask again.
import { useId, useState, useSyncExternalStore } from "react";
import { factOf, timingsIn, unitsOf, type PC } from "@rig/core";

const subs = new Set<() => void>();
const keyFor = (pc: PC) => `rig.ramTimings.${pc.id}`;
const kitNow = (pc: PC) => unitsOf(pc.units, "ram").map((u) => [factOf(u, "ram.part"), factOf(u, "ram.speed")].join()).join("|");
const load = (pc: PC) => { try { const kept = JSON.parse(localStorage.getItem(keyFor(pc)) ?? "null"); return kept?.kit === kitNow(pc) ? (kept.timings as string) : undefined; } catch { return undefined; } };
export const useTypedTimings = (pc: PC) => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => load(pc));

/** `need`: what's said of the ones typed before, which stand in the box to be corrected. */
export function TimingsAsk({ pc, need }: { pc: PC; need?: string }) {
  const was = useTypedTimings(pc), [text, setText] = useState(was ?? ""), id = useId(), ok = timingsIn(text);
  const save = () => { if (!ok) return; try { localStorage.setItem(keyFor(pc), JSON.stringify({ kit: kitNow(pc), timings: ok })); } catch { /* not kept */ } subs.forEach((f) => f()); };
  return (
    <form className="tu-ask" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <label htmlFor={id}>Memory timings in use, from CPU-Z or the BIOS</label>
      <div>
        <input id={id} className="input" inputMode="numeric" autoComplete="off" maxLength={16} placeholder="CL-tRCD-tRP-tRAS" value={text} onChange={(e) => setText(e.target.value)} />
        {text && text !== was && <button type="submit" className="btn primary" disabled={!ok}>Save</button>}
      </div>
      {was && need && <p>{need}</p>}
    </form>
  );
}
