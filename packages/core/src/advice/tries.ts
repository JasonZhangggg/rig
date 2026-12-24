// The memory kit as the rules see it, and the settings worth trying on it: the same figures go on the advice and on the
// memory page's ruler. All of them are the kit's own tested times, one tick shorter or counted at the next speed up.
import type { UnitFacts } from "../sheet/model";
import { chipsetOf, isAmd } from "./boards";
import { am5, arrow, gen11, gen12to14, gen8to10, zen2, zen3 } from "./cpus";
import { factsOf, type Facts } from "./facts";
import { mayTune } from "./gate";
import type { AdviceInput } from "./model";
import { inWords, profilesOf, refreshNs, scaled, type Timings } from "./timings";

export interface Kit {
  sticks: UnitFacts[];
  alike: boolean;
  /** More sticks than channels: two share a road. */
  doubled: boolean;
  mts?: number;
  /** The profile to use, or in use. For mixed sticks the slowest stick's. */
  best?: Timings;
  /** `best` is what it runs now: XMP or EXPO is on, at its own speed. */
  on: boolean;
  /** The road to the processor, in bits. */
  bits?: number;
  /** "XMP" or "EXPO", as the profile is called. */
  word: string;
}

const near = (a: number, b: number) => Math.abs(a - b) <= b * 0.012;

/** Which of a stick's profiles to use: its processor maker's own kind first, on AM5 none past 6000 where one is listed, then the fastest, the quickest to answer, and the lowest voltage. */
export function pickProfile(profiles: readonly Timings[], l: Facts): Timings | undefined {
  const own = profiles.filter((p) => p.name.startsWith("EXPO") === isAmd(l)), list = own.length ? own : profiles;
  const calm = am5(l) ? list.filter((p) => p.mts <= AM5_SYNC) : [];
  return [...(calm.length ? calm : list)].sort((a, b) => b.mts - a.mts || a.cl - b.cl || (a.volts ?? 0) - (b.volts ?? 0))[0];
}
/** The speed AMD calls the sweet spot for Ryzen 7000: memory and its controller at one clock (sources.amdSync). */
export const AM5_SYNC = 6000;

export function kitOf(l: Facts): Kit | null {
  const sticks = l.units("ram").filter((u) => u.kind === "stick");
  if (!sticks.length) return null;
  const mts = l.number("ram.speed"), now = l.text("ram.timings"), road = /(\d+) × (\d+)-bit/.exec(l.text("ram.channels") ?? "");
  const running = profilesOf(sticks[0]).find((p) => mts !== undefined && near(mts, p.mts) && inWords(p) === now);
  const picks = sticks.map((s) => pickProfile(profilesOf(s), l));
  const slowest = picks.every((p) => p) ? [...(picks as Timings[])].sort((a, b) => a.mts - b.mts)[0] : undefined;
  const best = running ?? slowest, bits = road ? Number(road[1]) * Number(road[2]) : undefined;
  return {
    sticks, alike: l.yes("ram.alike") === true, doubled: bits ? sticks.length > bits / 64 : sticks.length > 2,
    ...(mts ? { mts } : {}), ...(best ? { best } : {}), ...(bits ? { bits } : {}),
    on: l.yes("ram.fast") === true && running !== undefined, word: best?.name.replace(/ \d+$/, "") ?? "XMP or EXPO",
  };
}

// ----- The settings worth trying -----

export interface MemoryTry { id: "tighter" | "tightest" | "faster"; name: string; timings: Timings }

/** Speeds boards offer, on both of Intel's memory clocks. */
const DDR4 = [2133, 2400, 2666, 2800, 2933, 3000, 3200, 3333, 3466, 3600, 3733, 3800, 4000];

/**
 * The speed not to go past. AMD's fabric keeps up with the memory to 3600 on Zen 2 and, on a good Zen 3, past 3800
 * (sources.ryzen5000); on AM5 the controller does to 6000. Intel's 12th to 14th Gen run DDR4 in gear 1 to 3600
 * (sources.gears). The rest are Rig's own choice, set where no maker's figure was found: 3600 for the 8th to 10th Gen and
 * 6400 for DDR5 on Intel. Nothing for the 11th Gen, where a step past 2933 halves the controller's clock on most.
 */
function fastest(l: Facts, ddr: 4 | 5): number | undefined {
  if (ddr === 5) return am5(l) ? AM5_SYNC : gen12to14(l) || arrow(l) ? 6400 : undefined;
  if (gen11(l)) return undefined;
  return zen2(l) || gen12to14(l) || gen8to10(l) ? 3600 : zen3(l) ? 3800 : undefined;
}

/** Gear Down rounds an odd CAS latency up on AMD's DDR4, and it's on by default over 2667. */
const evenOnly = (l: Facts, t: Timings) => t.ddr === 5 || (isAmd(l) && !/^[12]T$/.test(l.text("ram.cr") ?? "") && t.mts > 2667);

/** What to try on this kit, or nothing when it isn't running at its own profile, isn't one kit, or the gate is shut. */
export function triesFor(l: Facts): MemoryTry[] {
  const kit = kitOf(l), p = kit?.best;
  if (!kit?.on || !p || !kit.alike || !mayTune(l) || !chipsetOf(l)?.can?.memory) return [];
  const out: MemoryTry[] = [], stick = kit.sticks[0];
  const row = { ...p, rcd: p.rcd - 1, rp: p.rp - 1, rc: p.ras + p.rp - 1 };
  out.push({ id: "tighter", name: "Tighter", timings: row });
  const cl = p.cl - (evenOnly(l, p) ? p.cl % 2 || 2 : 1), can = l.value("ram.cas", stick);
  if (Array.isArray(can) && can.includes(String(cl))) out.push({ id: "tightest", name: "Tighter still", timings: { ...row, cl } });
  // Two sticks on one road are harder on the controller, so no more speed there.
  const top = kit.doubled ? undefined : fastest(l, p.ddr);
  const next = p.ddr === 5 ? (Math.floor(p.mts / 200) + 1) * 200 : DDR4.find((s) => s > p.mts * 1.012);
  if (top && next && next <= top) out.push({ id: "faster", name: "Faster", timings: scaled(p, next, refreshNs(stick)) });
  return out;
}
export const memoryTries = (input: AdviceInput): MemoryTry[] => triesFor(factsOf(input));
