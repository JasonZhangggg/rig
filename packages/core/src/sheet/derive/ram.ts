// What Rig works out about memory: its clock from its speed, the real wait from its timings, and how much it can move.

import type { Derive } from "../derive";
import { isNoValue, type NoValue, type UnitFacts } from "../model";

const num = (u: UnitFacts, id: string) => (typeof u.facts[id] === "number" ? (u.facts[id] as number) : undefined);
const text = (u: UnitFacts, id: string) => (typeof u.facts[id] === "string" ? (u.facts[id] as string) : undefined);
/** Why the fact it's worked out from is missing, so the row says the same. */
const as = (u: UnitFacts, id: string): NoValue | undefined => { const v = u.facts[id]; return isNoValue(v) ? v : undefined; };

/** How many bits all channels carry at once, from "Dual channel (2 × 64-bit)". */
const busBits = (u: UnitFacts) => { const m = /(\d+) × (\d+)-bit/.exec(text(u, "ram.channels") ?? ""); return m ? Number(m[1]) * Number(m[2]) : undefined; };
/** MT/s over a road of so many bits, in GB a second. */
const move = (mts: number, bits: number) => Math.round((mts * bits) / 8 / 100) / 10;

export const ramDerived: Derive = {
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
