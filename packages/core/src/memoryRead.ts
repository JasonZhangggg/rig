// The timings a read is drawn with on the memory page (pages/memory/OneRead.tsx): the ones its sticks list for the speed
// the memory runs at, and what else they list. The timings the board really set can't be read yet, so every one here is
// a listed profile, and says whose list it is.
import { factOf, figureOf, unitsOf, type UnitFacts } from "./sheet";
import { offered } from "./memoryTable";
import { inWords, profilesOf, standardsOf, type Timings } from "./advice/timings";

export interface ListedRead {
  timings: Timings;
  /** "XMP 1", "EXPO 1", "JEDEC". */
  profile: string;
}
export interface MemoryReads {
  now: ListedRead;
  /** Now is a standard speed, and the sticks list a faster profile. */
  slower: boolean;
  /** What else they list, the one that says most first: the standard speed beside a fast profile, the fast ones beside a standard speed. */
  others: ListedRead[];
}

const near = (a: number, b: number) => Math.abs(a - b) <= b * 0.012;
const named = (t: Timings, standard: boolean): ListedRead => ({ timings: t, profile: standard ? "JEDEC" : t.name });

export function memoryReads(units: readonly UnitFacts[] | undefined): MemoryReads | null {
  const all = unitsOf(units, "ram").find((u) => u.kind === "all"), sticks = (units ?? []).filter((u) => u.part === "ram" && u.kind === "stick");
  const mts = factOf(all, "ram.speed"), words = figureOf(all, "ram.timings")?.value, profile = figureOf(all, "ram.profile")?.value;
  if (typeof mts !== "number" || typeof words !== "string") return null;
  const better = offered(typeof profile === "string" ? profile : undefined);
  const on = (t: Timings) => near(mts, t.mts) && inWords(t) === words;
  // Unlike sticks run at a speed one of them lists, so it's the one that lists these.
  for (const s of sticks) {
    const fast = profilesOf(s), plain = standardsOf(s);
    const f = fast.find((t) => on(t) && typeof profile === "string" && profile.startsWith(`${t.name},`)) ?? fast.find(on), j = f ? undefined : plain.find(on), now = f ?? j;
    if (!now) continue;
    const top = [...plain].sort((a, b) => b.mts - a.mts)[0], quick = fast.filter((t) => t !== f).sort((a, b) => b.mts - a.mts || Number(b.name === better) - Number(a.name === better) || a.cl - b.cl);
    // The slowest stick of a mixed set decides, so another stick's faster profile isn't one these can use.
    const most = Math.min(...sticks.map((x) => Math.max(0, ...profilesOf(x).map((t) => t.mts))));
    const others = [...(f && top ? [named(top, true)] : []), ...quick.filter((t) => t.mts <= most * 1.012).map((t) => named(t, false))].filter((o, i, list) => list.findIndex((x) => x.timings.mts === o.timings.mts && inWords(x.timings) === inWords(o.timings)) === i);
    return { now: named(now, !f), slower: !f && others.some((o) => o.timings.mts > mts * 1.02), others };
  }
  return null;
}
