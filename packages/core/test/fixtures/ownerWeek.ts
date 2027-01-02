// The owner's whole PC with a week behind it: what the tuning pages are tested and looked at with. Readings are invented.
import type { AdviceInput, CardVolts, UnitFacts } from "../../src";
import { NOW, week, type Play } from "./adviceLog";
import { i79700 } from "./units/cpu";
import { gamingScreen } from "./units/display";
import { rtx3070, uhd630 } from "./units/gpu";
import { z370 } from "./units/motherboard";
import { jasonFans, jasonNetwork, jasonPsu, jasonSound } from "./units/other";
import { jasonRam } from "./units/ram";
import { jasonDrives } from "./units/ssd";
import { windows11 } from "./units/windows";

/** Straight between two points of heat and duty, flat past them. */
export const duty = (from: [number, number], to: [number, number]) => (t: number) => Math.round(Math.max(from[1], Math.min(to[1], from[1] + ((t - from[0]) * (to[1] - from[1])) / (to[0] - from[0]))));
export const ownerPlay: Play = {
  card: "NVIDIA GeForce RTX 3070", cpu: "Intel Core i7-9700", gpu: { rest: [36, 41], game: [62, 70], peak: 82 }, cpuHeat: { rest: [32, 40], game: [60, 70], peak: 76 }, watts: { card: [185, 218], cpu: [55, 65] },
  cardDuty: duty([45, 30], [83, 70]), fans: [1, 2, 3, 4].map((n) => ({ name: `Fan #${n}`, duty: ({ cpu }) => duty([40, 30], [80, 70])(cpu), rpm: (d) => d * 16 })),
};
export const ownerVolts: CardVolts[] = [{ card: "NVIDIA GeForce RTX 3070", ms: 30 * 60_000, readings: 180, held: { "Power limit": 25 * 60_000 }, steps: [{ mv: 950, ms: 6 * 60_000, mhz: 1858, top: 1860 }, { mv: 975, ms: 18 * 60_000, mhz: 1906, top: 1920 }, { mv: 1000, ms: 6 * 60_000, mhz: 1935, top: 1935 }] }];
export const ownerUnits: UnitFacts[] = [rtx3070, uhd630, i79700, z370, ...jasonRam, jasonFans, jasonPsu, gamingScreen, ...jasonDrives, jasonNetwork, jasonSound, windows11];
export const ownerWeek = (more: Partial<AdviceInput> = {}): AdviceInput => ({ now: NOW, ...week(ownerPlay), pc: { kind: "tower", units: ownerUnits }, ramTimings: "15-17-17-35", ...more });
