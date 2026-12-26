// A fan curve for one fan, from what the background log saw of it: how hot its part gets at rest, in games and at worst,
// what the board set the fan to then, and the lowest it has been seen turning at.

import type { NonEmpty } from "./model";

/** One reading of a fan with the heat and the load it answers. */
export interface FanSample { temp: number; duty: number; rpm: number; /** Percent, the part's own. */ load: number }
export interface CurvePoint { temp: number; duty: number }

/** Half an hour of the log's samples, 30 seconds apart: fewer say nothing usual. */
export const ENOUGH = 60;
/** The least any curve sets. Noctua, on Intel's fan spec: below 20% "is not officially supported". */
export const LEAST_DUTY = 20;
const REST = 30, BUSY = 60, TURNS_RPM = 100;
/** Readings of a fan standing still before Rig says it does at that duty: one can be the moment it starts. */
const STILL = 3;
/** Rig's own choice of step between a quieter, the same and a cooler curve. */
const STEP = 10;

export type Wish = "quieter" | "same" | "cooler";
export interface FanUse {
  /** The top of where it rests, °C. */
  rest: number;
  /** Where it sits at work, °C. */
  low: number; high: number;
  peak: number;
  /** The lowest duty the fan was seen turning at, up to the next 5. */
  floor: number;
  /** The middle duty it ran at in games, to the nearest 5. */
  held: number;
}

const round5 = (n: number) => Math.round(n / 5) * 5, up5 = (n: number) => Math.min(100, Math.ceil(n / 5) * 5);
export function quantile(xs: readonly number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b), i = (s.length - 1) * q, lo = Math.floor(i);
  return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo);
}
export const median = (xs: readonly number[]) => quantile(xs, 0.5);

/** How this fan is used, or how many minutes of play or rest the log still lacks. */
export function fanUse(samples: readonly FanSample[]): FanUse | { play: number } | { idle: number } {
  const rest = samples.filter((s) => s.load < REST), busy = samples.filter((s) => s.load >= BUSY);
  if (busy.length < ENOUGH) return { play: Math.ceil((ENOUGH - busy.length) / 2) };
  if (rest.length < ENOUGH) return { idle: Math.ceil((ENOUGH - rest.length) / 2) };
  const hot = busy.map((s) => s.temp), low = Math.round(quantile(hot, 0.25)), high = Math.round(quantile(hot, 0.75));
  // A fan that slows down still turns at a duty it wouldn't start at, so the floor is over any it stood still at too.
  const still = samples.filter((s) => s.rpm < TURNS_RPM).map((s) => s.duty).sort((a, b) => b - a)[STILL - 1] ?? -1, turning = samples.filter((s) => s.rpm >= TURNS_RPM && s.duty > still).map((s) => s.duty);
  return {
    rest: Math.round(quantile(rest.map((s) => s.temp), 0.75)), low, high, peak: Math.round(samples.reduce((n, s) => Math.max(n, s.temp), 0)),
    floor: turning.length ? Math.max(LEAST_DUTY, up5(Math.max(still + 1, turning.reduce((a, b) => Math.min(a, b))))) : 100,
    held: round5(median(busy.filter((s) => s.temp >= low && s.temp <= high).map((s) => s.duty))),
  };
}

/**
 * The curve: its lowest duty at rest, about what it runs at now in games (or a step off it), and 100% by `full`, the
 * temperature just under where the part slows itself down. It never falls as the heat rises, and its nearly flat stretch
 * over the usual game heat is on purpose, so the sound doesn't follow every degree.
 */
export function fanCurveFor(use: FanUse, full: number, wish: Wish): NonEmpty<CurvePoint> {
  const duty = use.held + (wish === "quieter" ? -STEP : wish === "cooler" ? STEP : 0), low = Math.min(use.low, use.high - 2);
  const top = Math.min(full, Math.max(use.peak, use.high + 8));
  const wanted: CurvePoint[] = [{ temp: Math.min(use.rest + 3, low - 5), duty: use.floor }, { temp: low, duty: duty - 5 }, { temp: use.high, duty }];
  let least = use.floor;
  const points = wanted.filter((p) => p.temp <= top - 2).map((p) => ({ temp: p.temp, duty: (least = Math.min(100, Math.max(least, p.duty))) }));
  const last = { temp: top, duty: 100 }, [first, ...more] = points;
  return first ? [first, ...more, last] : [last];
}

/** The middle speed the fan was seen at near this duty. Undefined when it never ran there: no guess is made. */
export function rpmAt(samples: readonly FanSample[], duty: number): number | undefined {
  const near = samples.filter((s) => Math.abs(s.duty - duty) <= 3 && s.rpm >= TURNS_RPM).map((s) => s.rpm);
  return near.length >= 3 ? median(near) : undefined;
}
/** The duty the fan ran at around a temperature, in the log. */
export function dutyAt(samples: readonly FanSample[], temp: number): number | undefined {
  const near = samples.filter((s) => Math.abs(s.temp - temp) <= 1.5).map((s) => s.duty);
  return near.length >= 3 ? Math.round(median(near)) : undefined;
}
/** How much quieter, in dB: a fan's noise "goes as 50 log (RPM)", all else equal. */
export const quieterBy = (from: number, to: number) => 50 * Math.log10(from / to);
