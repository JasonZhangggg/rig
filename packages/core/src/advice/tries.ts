// The memory kit as the rules see it, and the settings worth trying on it: the same figures go on the advice and on the
// memory page's ruler. All of them are the kit's own tested times, one tick shorter or counted at the next speed up.
import type { UnitFacts } from "../sheet/model";
import { chipsetOf, isAmd } from "./boards";
import { am5, arrow, gen11, gen12to14, gen8to10, zen2, zen3 } from "./cpus";
import { factsOf, type Facts } from "./facts";
import { mayTune } from "./gate";
import type { AdviceInput } from "./model";
import { inWords, profilesOf, refreshNs, scaled, standardsOf, tick, ticksOf, type Timings } from "./timings";
import type { MemorySpeed, MemoryTool } from "./tools";
import type { NonEmpty } from "./model";
import { menusOf } from "./boards";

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
  /** The timings in use are known to be `best`'s: read, or typed in from CPU-Z. Until then `best` is what the profile lists, not what the board set. */
  read: boolean;
}

export const near = (a: number, b: number) => Math.abs(a - b) <= b * 0.012;

/** Which of a stick's profiles to use: its processor maker's own kind first, on AM5 none past 6000 where one is listed, then the fastest, the quickest to answer, and the lowest voltage. */
export function pickProfile(profiles: readonly Timings[], l: Facts): Timings | undefined {
  const own = profiles.filter((p) => p.name.startsWith("EXPO") === isAmd(l)), list = own.length ? own : profiles;
  const calm = am5(l) ? list.filter((p) => p.mts <= AM5_SYNC) : [];
  return [...(calm.length ? calm : list)].sort((a, b) => b.mts - a.mts || a.cl - b.cl || (a.volts ?? 0) - (b.volts ?? 0))[0];
}
/** The speed AMD calls the sweet spot for Ryzen 7000: memory and its controller at one clock (sources.amdSync). */
export const AM5_SYNC = 6000;

/** "CL16 18 18 36" or "16-18-18-36-2T" as Rig writes timings, or undefined when it isn't four of them. */
export const timingsIn = (typed: string | undefined) => { const n = typed?.match(/\d+/g); return n && n.length >= 4 ? n.slice(0, 4).join("-") : undefined; };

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
    read: best !== undefined && timingsIn(l.input.ramTimings) === inWords(best),
  };
}

// ----- The settings worth trying -----

export interface MemoryTry { id: "tighter" | "tightest" | "faster"; name: string; timings: Timings }

/** Speeds boards offer, on both of Intel's memory clocks. */
const DDR4 = [2133, 2400, 2666, 2800, 2933, 3000, 3200, 3333, 3466, 3600, 3733, 3800, 4000], DDR5 = Array.from({ length: 21 }, (_, i) => 4800 + i * 200);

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

/** What to try on this kit, or nothing when it isn't running at its own profile, isn't one kit, the timings in use aren't known, or the gate is shut. A step from the wrong start can be a jump. */
export function triesFor(l: Facts): MemoryTry[] {
  const kit = kitOf(l), p = kit?.best;
  if (!kit?.on || !kit.read || !p || !kit.alike || !mayTune(l) || !chipsetOf(l)?.can?.memory) return [];
  const out: MemoryTry[] = [], stick = kit.sticks[0];
  const row = { ...p, rcd: p.rcd - 1, rp: p.rp - 1, rc: p.ras + p.rp - 1 };
  if (holds(l, stick, row)) out.push({ id: "tighter", name: "Tighter", timings: row });
  const cl = p.cl - (evenOnly(l, p) ? p.cl % 2 || 2 : 1), can = l.value("ram.cas", stick);
  if (out.length && Array.isArray(can) && can.includes(String(cl))) out.push({ id: "tightest", name: "Tighter still", timings: { ...row, cl } });
  // Two sticks on one road are harder on the controller, so no more speed there.
  const top = kit.doubled ? undefined : fastest(l, p.ddr);
  const next = (p.ddr === 5 ? DDR5 : DDR4).find((s) => s > p.mts * 1.012), up = top && next && next <= top ? scaled(p, next, refreshNs(stick)) : undefined;
  if (up && holds(l, stick, up)) out.push({ id: "faster", name: "Faster", timings: up });
  return out;
}

// ----- The tool on the Tuning tab: every speed and tightness the kit may be asked for -----

/** The least time from reading a row to closing it (tRTP), ns: 7.5 in Samsung's data sheet and in JEDEC's DDR4 and DDR5. */
const READ_TO_CLOSE = 7.5;
/** What no step may go under: a CAS latency the chips list, a row held open long enough to be read, a whole row cycle, and the stick's own refresh time. */
function holds(l: Facts, stick: UnitFacts, t: Timings): boolean {
  const cas = l.value("ram.cas", stick), refresh = refreshNs(stick);
  return (!Array.isArray(cas) || cas.includes(String(t.cl))) && t.ras >= t.rcd + Math.ceil(READ_TO_CLOSE / tick(t.mts)) && t.rc >= t.ras + t.rp && (!t.rfc || !refresh || t.rfc >= ticksOf(refresh, t.mts, t.ddr));
}
/** The maker's tested times at a speed, then one tick shorter at a time: the row, the column, and how long a row stays open. */
function tighter(l: Facts, stick: UnitFacts, t: Timings): NonEmpty<Timings> {
  const row = { ...t, rcd: t.rcd - 1, rp: t.rp - 1, rc: t.ras + t.rp - 1 }, column = { ...row, cl: t.cl - (evenOnly(l, t) ? t.cl % 2 || 2 : 1) }, open = { ...column, ras: t.ras - 1, rc: t.ras + t.rp - 2 };
  const out: NonEmpty<Timings> = [t];
  for (const x of [row, column, open]) { if (!holds(l, stick, x)) break; out.push(x); }
  return out;
}
export function memoryTool(l: Facts, start: "tighter" | "faster" | "profile"): MemoryTool | undefined {
  const kit = kitOf(l), p = kit?.best, m = menusOf(l);
  if (!kit || !p) return undefined;
  const stick = kit.sticks[0], plain = standardsOf(stick)[0], menus = { ...(m?.speed ? { speed: m.speed } : {}), ...(m?.timings ? { timings: m.timings } : {}), ...(m?.profile ? { profile: m.profile } : {}) };
  const road = kit.bits ? { bits: kit.bits } : {};
  if (start === "profile") return plain && plain.mts < p.mts && Math.abs((kit.mts ?? 0) - plain.mts) < 50
    ? { kind: "memory", now: plain, plain, speeds: [{ mts: plain.mts, steps: [plain] }, { mts: p.mts, steps: [p] }], start: { kind: "memory", mts: p.mts, step: 0 }, menus, ...road } : undefined;
  const at = (mts: number): MemorySpeed => { const t = mts === p.mts ? p : scaled(p, mts, refreshNs(stick)); return { mts, steps: tighter(l, stick, t) }; };
  const list = p.ddr === 5 ? DDR5 : DDR4, top = kit.doubled ? 0 : fastest(l, p.ddr) ?? 0;
  const under = [...list].reverse().find((s) => s < p.mts / 1.012), over = list.filter((s) => s > p.mts * 1.012 && s <= top).slice(0, MOST_UP);
  // The maker's own profile may sit past what its chips list. Rig's own sums may not.
  const fits = (s: MemorySpeed) => holds(l, stick, s.steps[0]);
  const speeds: NonEmpty<MemorySpeed> = [at(p.mts), ...over.map(at).filter(fits)], next = speeds[1]?.mts;
  if (under) speeds.unshift(...[at(under)].filter(fits));
  if (start === "faster" ? !next : tighter(l, stick, p).length < 2) return undefined;
  return { kind: "memory", now: p, ...(plain ? { plain } : {}), speeds, start: start === "faster" ? { kind: "memory", mts: next, step: 0 } : { kind: "memory", mts: p.mts, step: 1 }, menus, ...road };
}
/** Speeds up to look at: past the next one they're only there to be compared. */
const MOST_UP = 3;

export const memoryTries = (input: AdviceInput): MemoryTry[] => triesFor(factsOf(input));
