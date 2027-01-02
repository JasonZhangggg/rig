// How much the four main parts' pages show: Simple is one large chart and the figures people look at most, Full is
// everything. One choice for all four, kept on this device. Full until someone picks Simple.
import { useSyncExternalStore } from "react";
import { arrowKeys } from "../../components/modal";

export type View = "simple" | "full";
/** The parts with both. */
export const HAS_VIEWS: ReadonlySet<string> = new Set(["cpu", "gpu", "ram", "ssd"]);

const KEY = "rig.view", subs = new Set<() => void>();
const kept = (): View => { try { return localStorage.getItem(KEY) === "simple" ? "simple" : "full"; } catch { return "full"; } };
/** Where it can't be kept, it holds while Rig is open. */
let here: View | null = null;
const read = () => here ?? kept();
export function setView(v: View) {
  try { localStorage.setItem(KEY, v); here = null; } catch { here = v; }
  subs.forEach((f) => f());
}
const subscribe = (f: () => void) => { subs.add(f); addEventListener("storage", f); return () => { subs.delete(f); removeEventListener("storage", f); }; };
export const useView = () => useSyncExternalStore(subscribe, read, (): View => "full");

export function ViewSwitch({ at, onPick }: { at: View; onPick: (v: View) => void }) {
  return (
    <div className="sp-switch" role="radiogroup" aria-label="How much to show" onKeyDown={arrowKeys("radio")}>
      {(["simple", "full"] as const).map((v) => <button key={v} type="button" role="radio" aria-checked={at === v} tabIndex={at === v ? 0 : -1} onClick={() => onPick(v)}>{v === "simple" ? "Simple" : "Full"}</button>)}
    </div>
  );
}
