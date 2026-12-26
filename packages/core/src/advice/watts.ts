// What a PC draws and what its parts may draw: the graphics card's power limit, and whether the supply is big enough.

import { factOf } from "../sheet/sheet";
import type { UnitFacts } from "../sheet/model";

/** The rest of a desktop: board, memory, drives and fans. Rig's own allowance, the one Upgrades counts with. */
export const REST_WATTS = 75;

export interface CardRange { now: number; usual: number; min: number; max: number }

/** A lower limit to try: 80% of what the card comes with, inside the range its maker allows. Null when that wouldn't lower it. */
export function lowerLimit(r: CardRange): number | null {
  const want = Math.max(r.min, Math.min(r.max, Math.round((r.usual * 0.8) / 5) * 5));
  return want < r.usual && want < r.now ? want : null;
}

/**
 * How far over its limit a card may go for a moment, and how far over its rating a supply must stand it: Intel's ATX 3
 * design guide, 336521 rev 2.1a, tables 3-1 (whole card) and 3-3 (450 W and under, or no 12V-2x6 plug). Microseconds.
 */
const cardPeak = (us: number) => (us <= 100 ? 3 : us >= 1e6 ? 1 : 4 - 0.2171 * Math.log(us));
const SUPPLY_PEAK: [us: number, times: number][] = [[100, 1.5], [1_000, 1.45], [10_000, 1.35], [100_000, 1.1], [1_000_000, 1]];

export interface PowerNeed {
  /** Everything at its limit at once. */
  load: number;
  /** The rating that stands the card's short peaks too, for a supply built to the older half of the table. */
  peak: number;
}
export function powerNeed(cpu: number, gpu: number, rest = REST_WATTS): PowerNeed {
  return { load: Math.round(cpu + gpu + rest), peak: Math.round(Math.max(...SUPPLY_PEAK.map(([us, times]) => (cpu + rest + cardPeak(us) * gpu) / times))) };
}

/**
 * The whole PC's supply the card's maker asks for, in watts. NVIDIA's "Required System Power" from its compare page, and
 * AMD's own pages and its RX 9000 guide, each opened on 2026-12-24. A card that isn't here has none.
 */
const ASKED: [RegExp, number][] = [
  [/RTX 5090/, 1000], [/RTX 5080/, 850], [/RTX 5070 Ti/i, 750], [/RTX 5070/, 650], [/RTX 5060 Ti/i, 600], [/RTX 50[56]0/, 550],
  [/RTX 4090/, 850], [/RTX 4080/, 750], [/RTX 4070 Ti/i, 700], [/RTX 4070/, 650], [/RTX 4060/, 550],
  [/RTX 3090 Ti/i, 850], [/RTX 3090/, 750], [/RTX 3080/, 750], [/RTX 3070 Ti/i, 750], [/RTX 3070/, 650], [/RTX 3060 Ti/i, 600], [/RTX 3060/, 550],
  [/RX 9070 XT/i, 750], [/RX 9070/, 650], [/RX 90[56]0/, 450], [/RX 7900 XTX/i, 800], [/RX 7900 XT\b/i, 750], [/RX 7800 XT/i, 700], [/RX 6700 XT/i, 650],
];
export const supplyAsked = (card: string) => (/laptop|mobile/i.test(card) ? undefined : ASKED.find(([re]) => re.test(card))?.[1]);

export interface CpuDraw { watts: number; from: "limit" | "maker" }
/**
 * What the processor may draw for a while. Its short limit as the board sets it, unless that's a "no limit": boards put
 * thousands of watts there, so over 400 W or three times its rating isn't counted. Then its maker's figure.
 */
export function cpuDraw(cpu: UnitFacts | undefined): CpuDraw | undefined {
  const num = (id: string) => { const v = factOf(cpu, id); return typeof v === "number" && v > 0 ? v : undefined; };
  const rated = num("cpu.tdp"), limit = num("cpu.pl2") ?? num("cpu.ppt");
  if (limit && limit <= 400 && (!rated || limit <= rated * 3)) return { watts: limit, from: "limit" };
  const maker = num("cpu.maxTurboPower") ?? rated;
  return maker ? { watts: maker, from: "maker" } : undefined;
}
