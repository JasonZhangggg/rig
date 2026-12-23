import { useSyncExternalStore } from "react";

// Findings marked done in Things to look at, per PC. A finding marked done stays away while it's still found, and comes
// back if it clears for a day and then is found again. Kept on this device.

const KEY = "rig.done";
const DAY = 24 * 60 * 60 * 1000;
/** Each PC's findings marked done, with when each was last still found. */
type Done = Record<string, Record<string, number>>;

let raw: string | null | undefined;
let cache: Done = {};
const watchers = new Set<() => void>();

/** Read afresh whenever what's stored changed, so the same marks are the same object between draws. */
function read(): Done {
  let now: string | null = null;
  try { now = localStorage.getItem(KEY); } catch { return cache; }
  if (now === raw) return cache;
  raw = now;
  try { const v = JSON.parse(now ?? "{}") as Done; cache = v && typeof v === "object" ? v : {}; } catch { cache = {}; }
  return cache;
}
function write(next: Done) {
  cache = next;
  try { raw = JSON.stringify(next); localStorage.setItem(KEY, raw); } catch { /* full or blocked: kept for this visit */ }
  watchers.forEach((f) => f());
}
const subscribe = (f: () => void) => { watchers.add(f); return () => { watchers.delete(f); }; };

/** The findings marked done on this PC. */
export const useDone = (pcId: string): Record<string, number> => useSyncExternalStore(subscribe, () => read()[pcId] ?? NONE, () => NONE);
const NONE: Record<string, number> = {};

export function markDone(pcId: string, id: string, now = Date.now()) {
  const all = read();
  write({ ...all, [pcId]: { ...all[pcId], [id]: now } });
}
/**
 * Keeps the keyboard where it was once a finding marked done with `button` goes: on the same button of the next one, or
 * the one before, or else on the first thing left in its section. Only when it went with it.
 */
export function stayAfterDone(button: HTMLElement) {
  const area = button.closest<HTMLElement>("section, [role='dialog']") ?? document.getElementById("main");
  const all = [...(area?.querySelectorAll<HTMLElement>(`.${button.classList[0]}`) ?? [])], at = all.indexOf(button);
  const near = [...all.slice(at + 1), ...all.slice(0, at).reverse()];
  setTimeout(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    const to = near.find((b) => b.isConnected) ?? area?.querySelector<HTMLElement>("button:not([disabled]), a[href]") ?? document.getElementById("main");
    to?.focus({ preventScroll: true });
  });
}
export function undoDone(pcId: string, id: string) {
  const all = read();
  const mine = { ...all[pcId] };
  delete mine[id];
  write({ ...all, [pcId]: mine });
}

/**
 * Keeps the marks in step with what's found now: one still found is seen again, and one gone for a day is let go, so
 * the finding shows if it comes back.
 */
export function settleDone(pcId: string, found: string[], now = Date.now()) {
  const mine = read()[pcId];
  if (!mine) return;
  const next: Record<string, number> = {};
  let changed = false;
  for (const [id, at] of Object.entries(mine)) {
    if (found.includes(id)) { next[id] = now - at > DAY / 24 ? now : at; changed ||= next[id] !== at; }
    else if (now - at < DAY) next[id] = at;
    else changed = true;
  }
  if (changed) write({ ...read(), [pcId]: next });
}

/** The toast's Undo for a mark: what it carries, and putting the finding back. */
const UNDO = "done:";
export const doneUndoKey = (pcId: string, id: string) => `${UNDO}${JSON.stringify([pcId, id])}`;
/** Undoes a mark from the toast's Undo. False when the Undo was for something else. */
export function undoDoneKey(key: string): boolean {
  if (!key.startsWith(UNDO)) return false;
  const [pcId, id] = JSON.parse(key.slice(UNDO.length)) as [string, string];
  undoDone(pcId, id);
  return true;
}
