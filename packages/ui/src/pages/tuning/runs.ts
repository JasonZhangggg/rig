// The changes being tried, kept on this device per PC: most need a restart in the middle, and Rig has to know where the
// person was when it opens again. Nothing here is uploaded.
import { useMemo, useSyncExternalStore } from "react";
import { cleanRuns, stillOn, type TuneRun } from "@rig/core";
import { useAppSelector } from "../../state";

const keyFor = (pcId: string) => `rig.tuning.${pcId}`;
const told = new Set<() => void>();
const kept = new Map<string, { raw: string | null; runs: TuneRun[] }>();

function read(pcId: string): TuneRun[] {
  let raw: string | null = null;
  try { raw = localStorage.getItem(keyFor(pcId)); } catch { /* storage unavailable: a run then lasts as long as the window */ return kept.get(pcId)?.runs ?? NONE; }
  const was = kept.get(pcId);
  if (was && was.raw === raw) return was.runs;
  let runs = NONE;
  try { runs = raw ? cleanRuns(JSON.parse(raw)) : NONE; } catch { /* not ours: start over */ }
  kept.set(pcId, { raw, runs });
  return runs;
}
const NONE: TuneRun[] = [];
function write(pcId: string, runs: TuneRun[]) {
  const raw = runs.length ? JSON.stringify(runs) : null;
  kept.set(pcId, { raw, runs });
  try { if (raw) localStorage.setItem(keyFor(pcId), raw); else localStorage.removeItem(keyFor(pcId)); } catch { /* storage unavailable */ }
  told.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  told.add(f);
  window.addEventListener("storage", f);
  return () => { told.delete(f); window.removeEventListener("storage", f); };
};

export interface Runs {
  runs: TuneRun[];
  of: (key: string) => TuneRun | undefined;
  put: (run: TuneRun) => void;
  drop: (key: string) => void;
}
/** Every change being tried or kept on the PC on screen, the newest first. One for a part that isn't in it any more is left out. */
export function useRuns(): Runs {
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const units = useAppSelector((c) => c.pc.units, Object.is), all = useSyncExternalStore(subscribe, () => read(pcId));
  const runs = useMemo(() => all.filter((r) => stillOn(r, units)), [all, units]);
  return useMemo(() => ({
    runs, of: (key) => runs.find((r) => r.key === key),
    put: (run) => write(pcId, [run, ...read(pcId).filter((r) => r.key !== run.key)]),
    drop: (key) => write(pcId, read(pcId).filter((r) => r.key !== key)),
  }), [runs, pcId]);
}
/** Not kept yet: there's a next step. */
export const underWay = (runs: readonly TuneRun[]) => runs.filter((r) => !r.kept);
