// What a screen's page works out to draw: the rates to set side by side, the band its refresh rate can move in, and what a
// picture takes of its cable. From the screen's own lists, with VESA's timing sum for a picture it doesn't list.

import { isTable, type UnitFacts } from "./sheet/model";
import type { ReadingId } from "./sheet/factIds";
import { factOf, figureOf, limitOf } from "./sheet/sheet";

const text = (u: UnitFacts, id: ReadingId) => { const v = factOf(u, id); return typeof v === "string" ? v : undefined; };
const num = (u: UnitFacts, id: ReadingId) => { const v = factOf(u, id); return typeof v === "number" ? v : undefined; };
const numbers = (s: string | undefined) => (s?.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);

/** Rates by whole hertz, as Windows and the box have them: 164.96 is 165. */
const whole = (hz: number) => Math.round(hz);
/** The rates the screen takes at a resolution, fastest first: from Windows' list, else its own. */
export function ratesAt(u: UnitFacts, resolution: string | undefined): number[] {
  const modes = u.facts["display.modes"], own = u.facts["display.timings"];
  const listed = isTable(modes) ? modes.rows.filter((r) => r[0] === resolution).flatMap((r) => numbers(String(r[1]))) : [];
  const all = listed.length ? listed : isTable(own) ? own.rows.filter((r) => r[0] === resolution).map((r) => numbers(String(r[1]))[0]) : [];
  return [...new Set(all.filter(Boolean).map(whole))].sort((a, b) => b - a);
}

/** Under its fastest by more than Windows' rounding, on a screen with a faster rate worth having. */
export const runsSlow = (now: number, most: number) => most >= 75 && most - now > 1;

/**
 * Up to three rates to see side by side: the one now first, or the fastest where the screen runs under it, then slower ones
 * it has. A screen with only 60 Hz gets 30 under it, so there's something to compare.
 */
export function motionRates(u: UnitFacts): number[] {
  const now = whole(num(u, "display.refresh") ?? 0);
  if (!now) return [];
  const most = whole(limitOf(u, "display.refreshMax") ?? now), first = runsSlow(now, most) ? [most, now] : [now];
  const has = ratesAt(u, text(u, "display.resolution")), low = first[first.length - 1];
  // A step down worth seeing: 144 beside 165 isn't.
  const step = has.find((r) => r <= low * 0.75 && r > 60), rest = [...(step ? [step] : []), ...(low > 60 ? [60] : [])];
  const all = [...first, ...rest].slice(0, 3);
  return all.length === 1 ? [...all, Math.round(low / 2)] : all;
}

export interface RateBand { low: number; high: number; /** Under it, the screen shows each frame more than once. */ below: boolean }
/** Where its refresh rate can follow a game's. Undefined without variable refresh. */
export function rateBand(u: UnitFacts): RateBand | undefined {
  const [low, high] = numbers(figureOf(u, "display.adaptive")?.text);
  return low && high ? { low, high, below: high >= low * 2 } : undefined;
}
/** Where a frame rate falls, and how often the screen draws then. */
export function inBand(b: RateBand, fps: number): { at: "in" | "past" | "under"; times: number; hz: number } {
  if (fps > b.high + 0.5) return { at: "past", times: 1, hz: b.high };
  if (fps >= b.low - 0.5) return { at: "in", times: 1, hz: fps };
  const times = b.below ? Math.ceil(b.low / Math.max(1, fps)) : 1;
  return { at: "under", times, hz: b.below ? fps * times : b.low };
}

export interface Picture { w: number; h: number; hz: number; bits: number }
/** The pixel clock of a picture, in MHz: the screen's own where it lists it, else VESA's reduced blanking (CVT 1.2: 160 pixels a line and at least 460 µs a frame). */
export function pixelClock(u: UnitFacts, { w, h, hz }: Omit<Picture, "bits">): number {
  const size = `${w} × ${h}`, own = u.facts["display.timings"];
  if (text(u, "display.resolution") === size && whole(num(u, "display.refresh") ?? 0) === hz && num(u, "display.pixelClock")) return num(u, "display.pixelClock")!;
  const listed = isTable(own) ? own.rows.find((r) => r[0] === size && r[2] && whole(numbers(String(r[1]))[0]) === hz) : undefined;
  if (listed) return numbers(String(listed[2]))[0];
  const line = (1e6 / hz - 460) / h;
  return ((w + 160) * (h + Math.floor(460 / line) + 1) * hz) / 1e6;
}
/** Gb/s a picture takes, in the format the screen gets now. */
export function pictureTakes(u: UnitFacts, p: Picture): number {
  const format = text(u, "display.format") ?? "", per = format.includes("4:2:2") ? 2 : format.includes("4:2:0") ? 1.5 : 3;
  return (pixelClock(u, p) * p.bits * per) / 1000;
}

export interface CableTry {
  /** What goes down it now, and what it has room for, in Gb/s. */
  now: Picture;
  room: number;
  sizes: { w: number; h: number; name: string }[];
  rates: number[];
  bits: number[];
}
const WIDE: [number, number, string][] = [[1920, 1080, "1080p"], [2560, 1440, "1440p"], [3840, 2160, "4K"]];
/** What to try on the cable: this screen's size and the next one up, its own rates, and 8 or 10 bits. Undefined where the link's speed or the picture isn't known. */
export function cableTry(u: UnitFacts): CableTry | undefined {
  const [w, h] = numbers(text(u, "display.resolution")), hz = whole(num(u, "display.refresh") ?? 0), [bits] = numbers(text(u, "display.bits")), [room] = numbers(text(u, "display.carries"));
  if (!w || !h || !hz || !bits || !room) return undefined;
  const at = WIDE.findIndex(([x, y]) => x === w && y === h), sizes = at < 0 ? [{ w, h, name: `${w} × ${h}` }] : WIDE.slice(at, at + 2).map(([x, y, name]) => ({ w: x, h: y, name }));
  const has = ratesAt(u, text(u, "display.resolution"));
  const rates = [...new Set([hz, ...has.slice(0, 1), ...has.filter((r) => r === 60 || r === 120 || r === 144)])].sort((a, b) => a - b).slice(-4);
  return { now: { w, h, hz, bits }, room, sizes, rates: rates.includes(hz) ? rates : [hz, ...rates.slice(1)], bits: [...new Set([8, 10, bits])].sort((a, b) => a - b) };
}

/** Which screen a window is on, by the size and place the browser gives for it (its own pixels, `scale` of the screen's to one). Undefined when two could be it. */
export function screenHere(units: readonly UnitFacts[], at: { w: number; h: number; left?: number; top?: number; scale: number }): UnitFacts | undefined {
  const near = (a: number, b: number) => Math.abs(a - b) <= 4;
  const alike = units.filter((u) => { const [w, h] = numbers(text(u, "display.resolution")); return w && h && near(w, at.w * at.scale) && near(h, at.h * at.scale); });
  if (alike.length < 2 || at.left === undefined) return alike.length === 1 ? alike[0] : undefined;
  // The main screen starts at 0, 0 whatever the others are scaled to.
  const placed = alike.filter((u) => { const [x, y] = (text(u, "display.place") ?? "").split(",").map(Number); return (at.left === 0 && (at.top ?? 0) === 0) === (x === 0 && y === 0); });
  return placed.length === 1 ? placed[0] : undefined;
}
