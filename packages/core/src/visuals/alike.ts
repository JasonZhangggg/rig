// Two stretches of readings set against each other fairly: a game against the same game, rest against rest. A week with
// more Cyberpunk in it runs hotter whatever was done to the PC.

import { median } from "../insights";
import { MEASURE_MIN_WINDOWS } from "../measure";
import type { HistoryKey, HistoryPoint } from "../model";

/** One kind of use, with what the reading mostly was in each stretch. */
export interface Alike { use: "game" | "gaming" | "idle"; name: string; was: number; now: number }

const reads = (points: readonly HistoryPoint[], k: HistoryKey, keep: (p: HistoryPoint) => boolean) => points.flatMap((p) => (keep(p) && p[k] != null ? [p[k]] : []));

/**
 * What `k` mostly read in the same kind of use in both stretches, each with three hours of it. Gaming is the game played
 * most in both; only without one is it all gaming together. Give points as `asPlayed` has them.
 */
export function alike(before: readonly HistoryPoint[], after: readonly HistoryPoint[], k: HistoryKey): Alike[] {
  const pair = (use: Alike["use"], name: string, keep: (p: HistoryPoint) => boolean): (Alike & { n: number }) | null => {
    const a = reads(before, k, keep), b = reads(after, k, keep), n = Math.min(a.length, b.length);
    return n < MEASURE_MIN_WINDOWS ? null : { use, name, was: median(a)!, now: median(b)!, n };
  };
  const names = [...new Set(after.flatMap((p) => (p.game ? [p.game] : [])))];
  const same = names.flatMap((g) => pair("game", `In ${g}`, (p) => p.game === g) ?? []).sort((a, b) => b.n - a.n)[0];
  return [same ?? pair("gaming", "While gaming", (p) => !!p.game), pair("idle", "When idle", (p) => !p.busy)].flatMap((x) => {
    if (!x) return [];
    const { n: _n, ...row } = x;
    return [row];
  });
}
