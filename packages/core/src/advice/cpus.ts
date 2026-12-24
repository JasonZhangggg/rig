// What the rules need to know of a processor: whose it is, its design, and the memory speed its maker promises.
import { cpuLimit, HOT_MARGIN } from "../limits";
import type { LoadTestResult } from "../pcTest";
import { usualRange } from "../usualRange";
import type { Facts } from "./facts";

export const cpuName = (l: Facts) => (l.units("cpu")[0]?.name ?? "").replace(/^(Intel |AMD )/, "").replace(/^Core /, "");
const design = (l: Facts) => l.text("cpu.codeName") ?? "";
const is = (re: RegExp) => (l: Facts) => re.test(design(l));
export const zen2 = is(/^(Matisse|Renoir|Castle Peak)/);
export const zen3 = is(/^(Vermeer|Cezanne)/);
/** AM5: Ryzen 7000, 8000G and 9000. */
export const am5 = is(/^(Raphael|Granite Ridge|Phoenix|Hawk Point)/);
/** 12th to 14th Gen, which take DDR4 or DDR5 and have gears. */
export const gen12to14 = is(/^(Alder|Raptor) Lake/);
/** 8th to 10th Gen: DDR4 only, and no gears. */
export const gen8to10 = is(/^(Coffee|Comet) Lake/);
export const gen11 = is(/^Rocket Lake/);
export const arrow = is(/^Arrow Lake/);
const x3d = (l: Facts) => /X3D/i.test(cpuName(l));
/** The 5000 series with V-Cache: AMD opened only its memory and fabric. */
export const closedX3d = (l: Facts) => x3d(l) && zen3(l);

export interface Promised { mts: number; by: "Intel" | "AMD"; url?: string; /** It's the figure for four sticks. */ four?: true }
const AMD_PAGE = (series: string, model: string) => `https://www.amd.com/en/products/processors/desktops/ryzen/${series}-series/amd-ryzen-${model}.html`;
/** With four sticks AMD promises less. Its pages for one model of each design, by ranks a stick. Read 24 December 2026. */
const FOUR: [design: RegExp, one: number, two: number, url: string][] = [
  [/^Raphael/, 3600, 3600, AMD_PAGE("7000", "7-7800x3d")],
  [/^Granite Ridge/, 3600, 3600, AMD_PAGE("9000", "7-9800x3d")],
  [/^Vermeer/, 2933, 2667, AMD_PAGE("5000", "7-5800x3d")],
];
/** The memory speed the processor's maker promises for this type and number of sticks. */
export function promised(l: Facts): Promised | undefined {
  const type = l.text("ram.type"), found = type && new RegExp(`${type}-(\\d+)`).exec(l.text("cpu.memory") ?? "")?.[1];
  const by = l.text("cpu.vendor") === "AuthenticAMD" ? "AMD" : "Intel";
  const four = l.units("ram").filter((u) => u.kind === "stick").length === 4 ? FOUR.find(([d]) => d.test(design(l))) : undefined;
  if (four) return { mts: (l.number("ram.ranks") ?? 1) > 1 ? four[2] : four[1], by, url: four[3], four: true };
  return found ? { mts: Number(found), by } : undefined;
}

/** °C the processor had left at its hottest this week. Undefined without a week's readings. */
export function roomLeft(l: Facts): number | undefined {
  const peak = usualRange(l.input.history ?? [], "cpu", l.input.now).peak?.temp;
  return peak === undefined ? undefined : (l.number("cpu.tjmax") ?? cpuLimit(l.units("cpu")[0]?.name ?? "")) - peak;
}
/** Within the margin Rig's other checks call running hot: nothing that adds heat is offered then. */
export const runsHot = (l: Facts) => { const left = roomLeft(l); return left !== undefined && left <= HOT_MARGIN; };

export interface LoadRun { clock: number; watts: number; temp: number }
/** How the processor settled in Rig's own load test: the averages over its second half. */
export function lastLoadRun(l: Facts): LoadRun | undefined {
  const t = (l.input.tests ?? []).find((x): x is LoadTestResult => x.kind === "load" && x.target !== "gpu" && !x.stopped && x.ranFor >= 120);
  const half = t?.samples.filter((s) => s.s >= t.ranFor / 2) ?? [];
  const mean = (pick: (s: (typeof half)[number]) => number | null | undefined) => { const xs = half.map(pick).filter((v): v is number => v != null); return xs.length >= 10 ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined; };
  const clock = mean((s) => s.cpuClock), watts = mean((s) => s.cpuPower), temp = mean((s) => s.cpuTemp);
  return clock && watts && temp ? { clock, watts, temp } : undefined;
}
