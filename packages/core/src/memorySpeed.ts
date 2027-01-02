// What the memory runs at beside what its sticks were sold as, and who says so. The board's table isn't asked for the
// rated speed: overclocked by hand, it gives the overclocked one there too.
import { ratedLatency, ratedSpeed } from "./diagnose";
import type { UnitFacts } from "./sheet/model";
import { factOf, figureOf, limitOf, unitsOf } from "./sheet/sheet";

export interface MemoryRating { mts: number; cl?: number; /** "the stick's own list", "its part number". */ by: string }
export interface MemoryNow {
  type?: string;
  now?: number;
  /** Of unlike sticks the slowest one's, as they all run at one speed. Missing where any stick's isn't known. */
  rated?: MemoryRating;
  overclocked: boolean;
}

/** Over by more than a board's rounding: 3066 for 3000 is a step up, 2934 for 2933 isn't. */
const OVER = 1.02;

/** What a stick was sold as. */
export const ratingOf = (stick: UnitFacts): MemoryRating | undefined => {
  const speed = figureOf(stick, "ram.ratedSpeed"), cl = limitOf(stick, "ram.ratedCas");
  return typeof speed?.value === "number" ? { mts: speed.value, ...(cl ? { cl } : {}), by: speed.said ? "its part number" : "the stick's own list" } : undefined;
};
const slowest = (all: readonly (MemoryRating | undefined)[]) =>
  (all.length && all.every((r) => r) ? [...(all as MemoryRating[])].sort((a, b) => a.mts - b.mts || (b.cl ?? 0) - (a.cl ?? 0))[0] : undefined);

export const overRated = (now: number, rated: number) => now > rated * OVER;

/** The rating of sticks known only by their part numbers, as Windows lists them. */
export function ratingByPart(parts: readonly (string | null | undefined)[]): MemoryRating | undefined {
  return slowest(parts.map((p) => { const mts = ratedSpeed(p), cl = ratedLatency(p); return mts ? { mts, ...(cl ? { cl } : {}), by: "its part number" } : undefined; }));
}

export function memorySpeed(units: readonly UnitFacts[] | undefined): MemoryNow | null {
  const all = unitsOf(units, "ram").find((u) => u.kind === "all"), sticks = unitsOf(units, "ram").filter((u) => u.kind === "stick");
  const type = factOf(all, "ram.type"), now = factOf(all, "ram.speed"), rated = slowest(sticks.map(ratingOf));
  if (typeof now !== "number" && !rated) return null;
  return { ...(typeof type === "string" ? { type } : {}), ...(typeof now === "number" ? { now } : {}), ...(rated ? { rated } : {}), overclocked: typeof now === "number" && !!rated && overRated(now, rated.mts) };
}

/** "2400 CL16". */
export const ratingWords = (r: Pick<MemoryRating, "mts" | "cl">) => `${r.mts}${r.cl ? ` CL${r.cl}` : ""}`;
