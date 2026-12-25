// What Rig works out about memory: its clock from its speed, the real wait from its timings, and how much it can move.

import type { Derive } from "../derive";
import { ratedLatency, ratedSpeed } from "../../diagnose";
import { isNoValue, isTable, type NoValue, type UnitFacts } from "../model";

const num = (u: UnitFacts, id: string) => (typeof u.facts[id] === "number" ? (u.facts[id] as number) : undefined);
const text = (u: UnitFacts, id: string) => (typeof u.facts[id] === "string" ? (u.facts[id] as string) : undefined);
/** Why the fact it's worked out from is missing, so the row says the same. */
const as = (u: UnitFacts, id: string): NoValue | undefined => { const v = u.facts[id]; return isNoValue(v) ? v : undefined; };

/** How many bits all channels carry at once, from "Dual channel (2 × 64-bit)". */
const busBits = (u: UnitFacts) => { const m = /(\d+) × (\d+)-bit/.exec(text(u, "ram.channels") ?? ""); return m ? Number(m[1]) * Number(m[2]) : undefined; };
/** MT/s over a road of so many bits, in GB a second. */
const move = (mts: number, bits: number) => Math.round((mts * bits) / 8 / 100) / 10;

/** The fastest speed in the stick's own list, with the timings it asks for there. */
function best(u: UnitFacts): { mts: number; cl?: number } | undefined {
  const all = ["ram.profiles", "ram.jedec"].flatMap((id) => { const t = u.facts[id]; return isTable(t) ? t.rows : []; })
    .map((r) => ({ mts: Number(/(\d+)$/.exec(String(r[1] ?? ""))?.[1]), cl: parseInt(String(r[2] ?? ""), 10) || undefined })).filter((r) => r.mts);
  return all.sort((a, b) => b.mts - a.mts)[0];
}
const unrated = (u: UnitFacts): NoValue => ({ why: "nofigure", say: u.kind === "soldered" ? "Soldered memory runs at the speed its maker set" : "Rated speed unknown: its part number doesn't say" });

export const ramDerived: Derive = {
  "ram.ratedSpeed": (u, from) => (from === "sum" ? best(u)?.mts : ratedSpeed(text(u, "ram.part")) ?? unrated(u)),
  "ram.ratedCas": (u, from) => (from === "sum" ? best(u)?.cl : (best(u) ? undefined : ratedLatency(text(u, "ram.part"))) ?? unrated(u)),
  "ram.clock": (u) => { const s = num(u, "ram.speed"); return s ? s / 2 : as(u, "ram.speed"); },
  // CL ticks of a clock that takes 2000 / MT/s nanoseconds.
  "ram.latency": (u) => {
    const s = num(u, "ram.speed"), cl = parseInt(text(u, "ram.timings") ?? "", 10);
    return s && cl > 0 ? (2000 * cl) / s : as(u, "ram.timings") ?? as(u, "ram.speed");
  },
  "ram.bandwidth": (u) => { const s = num(u, "ram.speed"), bits = busBits(u); return s && bits ? move(s, bits) : as(u, "ram.speed") ?? as(u, "ram.channels"); },
  // One stick is 64 bits wide.
  "ram.peak": (u) => { const s = num(u, "ram.now"); return s && u.id !== "soldered" ? move(s, 64) : as(u, "ram.now") ?? { why: "unsupported", say: "Shown for all the memory together" }; },
};
