// Memory timings at another speed: the time the maker tested, in nanoseconds, counted in ticks of the new clock.
import { isTable, type FactTable, type UnitFacts } from "../sheet/model";

/** One row of a stick's own list: a profile (XMP, EXPO) or a standard speed. Waits in clock ticks. */
export interface Timings { name: string; ddr: 4 | 5; mts: number; cl: number; rcd: number; rp: number; ras: number; rc: number; rfc?: number; volts?: number }

/** A tick, in ns. Memory moves data twice in each. */
export const tick = (mts: number) => 2000 / mts;
export const waitNs = (t: Pick<Timings, "cl" | "mts">) => t.cl * tick(t.mts);
export const inWords = (t: Pick<Timings, "cl" | "rcd" | "rp" | "ras">) => `${t.cl}-${t.rcd}-${t.rp}-${t.ras}`;
/** GB/s at most, over a road this many bits wide. */
export const gbps = (mts: number, bits: number) => (mts * bits) / 8000;

/**
 * A time as whole ticks, by JEDEC's rounding: always up, but a hair over a tick still counts as that tick. The hair is
 * 2.5% of a tick on DDR4 and 0.3% of the time on DDR5, as the helper reads sticks (Spd.cs). It gives every refresh time
 * in Samsung's table exactly (sources.samsung in rules/memory.ts).
 */
export const ticksOf = (ns: number, mts: number, ddr: 4 | 5) => (ddr === 5 ? Math.floor((ns * 0.997) / tick(mts) + 1) : Math.floor(ns / tick(mts) + 0.974));

/** The same waits in time at another speed: a place to start, since nobody tested the chips there. `rfcNs`: the least refresh time the stick asks for. */
export function scaled(t: Timings, mts: number, rfcNs = 0): Timings {
  const at = (n: number) => ticksOf(n * tick(t.mts), mts, t.ddr);
  const cl = at(t.cl), rcd = at(t.rcd), rp = at(t.rp), ras = at(t.ras);
  // DDR5 chips take only even CAS latencies.
  return { ...t, mts, cl: t.ddr === 5 ? cl + (cl % 2) : cl, rcd, rp, ras, rc: Math.max(at(t.rc), ras + rp), ...(t.rfc ? { rfc: Math.max(at(t.rfc), rfcNs ? ticksOf(rfcNs, mts, t.ddr) : 0) } : {}) };
}

const rows = (t: FactTable | undefined): Timings[] => (t?.rows ?? []).flatMap((r): Timings[] => {
  const at = (col: RegExp) => r[t!.cols.findIndex((c) => col.test(c))];
  const speed = /^DDR([45])\S*-(\d+)$/.exec(String(at(/^Speed$/))), waits = String(at(/^CL-/)).split("-").map(Number);
  if (!speed || waits.length !== 4 || waits.some((n) => !(n > 0))) return [];
  // DDR5 lists three voltages, "1.40 / 1.40 / 1.80 V": the first is the memory's own.
  const [cl, rcd, rp, ras] = waits, rc = Number(at(/^tRC$/)), rfc = Number(at(/^tRFC$/)), volts = parseFloat(String(at(/^V/)));
  return [{ name: String(at(/^Profile$/)), ddr: speed[1] === "5" ? 5 : 4, mts: Number(speed[2]), cl, rcd, rp, ras, rc: rc > 0 ? rc : ras + rp, ...(rfc > 0 ? { rfc } : {}), ...(volts > 0 ? { volts } : {}) }];
});
const listed = (stick: UnitFacts, id: "ram.profiles" | "ram.jedec") => { const v = stick.facts[id]; return rows(isTable(v) ? v : undefined); };
export const profilesOf = (stick: UnitFacts) => listed(stick, "ram.profiles");
export const standardsOf = (stick: UnitFacts) => listed(stick, "ram.jedec");
/** The stick's own least refresh time (tRFC1), in ns. */
export function refreshNs(stick: UnitFacts): number | undefined {
  const t = stick.facts["ram.times"], v = isTable(t) ? t.rows.find((r) => /tRFC1/.test(String(r[0])))?.[1] : undefined;
  return typeof v === "number" ? v : undefined;
}
