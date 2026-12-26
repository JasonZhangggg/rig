// What a table on Apps shows, kept on this device: which columns, and whether apps stand in groups.
import { useSyncExternalStore } from "react";

const KEY = "rig.apps", subs = new Set<() => void>();
export interface Prefs { columns: Partial<Record<string, string[]>>; flat?: boolean }
const NONE: Prefs = { columns: {} };
let raw: string | null | undefined, now: Prefs = NONE;
/** Read again only when what's kept has changed, so a table isn't drawn for nothing. Where it can't be kept, it holds while Rig is open. */
export function prefs(): Prefs {
  let at: string | null;
  try { at = localStorage.getItem(KEY); } catch { return now; }
  if (at !== raw) {
    raw = at;
    try { const p = JSON.parse(at ?? "null") as Prefs | null; now = p && typeof p === "object" && p.columns && typeof p.columns === "object" ? p : NONE; } catch { now = NONE; }
  }
  return now;
}
export function setPrefs(next: Partial<Prefs>) {
  const to = { ...prefs(), ...next };
  try { localStorage.setItem(KEY, JSON.stringify(to)); } catch { now = to; }
  subs.forEach((f) => f());
}
const subscribe = (f: () => void) => { subs.add(f); addEventListener("storage", f); return () => { subs.delete(f); removeEventListener("storage", f); }; };
export const usePrefs = () => useSyncExternalStore(subscribe, prefs, () => NONE);
