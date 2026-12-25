// How long an SSD lasts: which count runs out first, the maker's rated writes or the drive's own, and in how many years at
// the pace it's written to. Every number is the drive's own or its maker's. Where they say too little there's no answer,
// only why.

import type { HistoryPoint } from "./model";
import type { ReadingId } from "./sheet/factIds";
import { factOf, limitOf } from "./sheet/sheet";
import { driveMedia } from "./sheet/derive/ssd";
import type { UnitFacts } from "./sheet/model";

const DAY = 864e5, TB = 1e12;
/** A pace from fewer days than this can be one big download. */
const PACE_DAYS = 14;
/** A drive that has run for less than this has written too little to follow. */
const NEW_HOURS = 30 * 24;
/** The life counts go by whole percents, so under this a line would follow the rounding. */
const FRESH = 2, OWN_FROM = 3;

/** How much a drive took lately and how long it was on, from its own counters some days apart. */
export interface DrivePace { days: number; gbADay: number; hoursADay: number }

/** What a drive's counters said on one day: when, bytes written, and hours it has been on. */
export type WrittenDay = [t: number, bytes: number, hours: number];
export type WrittenLog = Record<string, WrittenDay[]>;

const num = (u: UnitFacts, id: ReadingId) => { const v = factOf(u, id); return typeof v === "number" ? v : undefined; };
/** By serial number, as Windows' disk numbers change. The log never leaves the PC. */
const keyOf = (u: UnitFacts) => (typeof u.facts["ssd.serial"] === "string" ? u.facts["ssd.serial"] : `${u.id} ${u.name}`);

/** Keeps one reading a day of each drive for a month, and works out each one's pace over it, by unit id. */
export function writtenPace(units: readonly UnitFacts[], log: WrittenLog, now: number): { pace: Record<string, DrivePace>; log: WrittenLog; changed: boolean } {
  let changed = false;
  const next: WrittenLog = {}, pace: Record<string, DrivePace> = {};
  for (const [key, days] of Object.entries(log)) {
    const kept = days.filter(([t]) => t <= now && now - t <= 31 * DAY);
    if (kept.length) next[key] = kept;
    if (kept.length !== days.length) changed = true;
  }
  for (const u of units) {
    const bytes = num(u, "ssd.written"), hours = num(u, "ssd.hours");
    if (u.part !== "ssd" || bytes === undefined || hours === undefined) continue;
    const key = keyOf(u);
    let days = next[key] ?? [];
    // Both only ever go up: a lower one is another drive.
    if (days.some((d) => d[1] > bytes || d[2] > hours)) { days = []; changed = true; }
    if (!days.length || new Date(days[days.length - 1][0]).toDateString() !== new Date(now).toDateString()) { days = [...days, [now, bytes, hours]]; changed = true; }
    next[key] = days;
    const [t, b, h] = days[0], over = (now - t) / DAY;
    if (over >= PACE_DAYS) pace[u.id] = { days: Math.round(over), gbADay: (bytes - b) / 1e9 / over, hoursADay: Math.min(24, (hours - h) / over) };
  }
  return { pace, log: next, changed };
}

/** Hours a day this PC was on, by Rig's own history of it. Undefined with under two weeks of it. */
export function hoursADay(points: readonly Pick<HistoryPoint, "t">[], now: number): number | undefined {
  const at = points.map((p) => p.t).filter((t) => t <= now && now - t <= 31 * DAY).sort((a, b) => a - b);
  if (at.length < 2 || now - at[0] < PACE_DAYS * DAY) return undefined;
  const gaps = at.slice(1).map((t, i) => t - at[i]).sort((a, b) => a - b), step = gaps[gaps.length >> 1];
  return Math.min(24, (at.length * step) / 36e5 / ((now - at[0]) / DAY));
}

export interface DriveLife {
  kind: "line";
  /** Percent of its life used. */
  used: number;
  wroteTb: number;
  ratedTb?: number;
  /** Which count runs out first: the maker's rated writes, or the drive's own. */
  first: "rated" | "own";
  /** Percent of its life one more terabyte takes, by that count. */
  perTb: number;
  /** Its pace so far, and where that's from: its counters over some days, or its whole life at the hours a day this PC is on. */
  gbADay: number;
  from: { days: number } | { hoursADay: number };
  /** Years in use so far, at that many hours a day. */
  years: number;
}
/** Why there's no line. disk: writing doesn't wear it. none: it counts neither. new, fresh: too little yet. pace: Rig doesn't know how fast it's written to. */
export interface NoDriveLife { kind: "disk" | "none" | "new" | "fresh" | "pace"; used?: number; wroteTb?: number; ratedTb?: number }

export function driveLife(u: UnitFacts, pace?: DrivePace, onADay?: number): DriveLife | NoDriveLife {
  if (driveMedia(u) === "hdd") return { kind: "disk" };
  const left = num(u, "ssd.life"), written = num(u, "ssd.written"), rated = limitOf(u, "ssd.tbw"), hours = num(u, "ssd.hours");
  const wroteTb = written === undefined ? undefined : written / TB, ratedTb = rated === undefined ? undefined : rated / TB;
  const used = left !== undefined ? 100 - left : wroteTb !== undefined && ratedTb ? Math.min(100, (wroteTb / ratedTb) * 100) : undefined;
  if (used === undefined) return { kind: "none" };
  const known = { used, ...(wroteTb !== undefined ? { wroteTb } : {}), ...(ratedTb ? { ratedTb } : {}) };
  if (!wroteTb || hours === undefined) return { kind: "pace", ...known };
  if (hours < NEW_HOURS) return { kind: "new", ...known };
  const own = left !== undefined && used >= OWN_FROM && wroteTb > 1 ? used / wroteTb : 0, byRating = ratedTb ? 100 / ratedTb : 0;
  if (used < FRESH || !(own || byRating)) return { kind: "fresh", ...known };
  const use = pace?.hoursADay || onADay;
  if (!use) return { kind: "pace", ...known };
  return {
    kind: "line", used, wroteTb, ...(ratedTb ? { ratedTb } : {}), first: own > byRating ? "own" : "rated", perTb: Math.max(own, byRating),
    ...(pace?.hoursADay ? { gbADay: pace.gbADay, from: { days: pace.days } } : { gbADay: ((wroteTb * 1000) / hours) * use, from: { hoursADay: use } }),
    years: hours / use / 365,
  };
}

/** Percent of its life a year takes at a pace. */
export const lifeAYear = (l: Pick<DriveLife, "perTb">, gbADay: number) => ((gbADay * 365) / 1000) * l.perTb;
/** Years until it's used up at a pace, and until `at` percent of it is. */
export const yearsLeft = (l: Pick<DriveLife, "perTb" | "used">, gbADay: number, at = 100) => (gbADay > 0 ? Math.max(0, at - l.used) / lifeAYear(l, gbADay) : Infinity);
/** The pace that uses a drive up along a line through `used` percent in `years`: what dragging its end asks for. */
export const paceThrough = (l: Pick<DriveLife, "perTb" | "used">, years: number, used: number) => ((Math.max(0.02, used - l.used) / Math.max(0.01, years)) * 1000) / 365 / l.perTb;

export function yearsWords(y: number): string {
  if (y > 100) return "Over 100 years";
  if (y >= 10) return `About ${Math.round(y)} years`;
  const months = Math.round(y * 12);
  if (months >= 18) return `About ${(Math.round(y * 10) / 10).toString()} years`;
  return months < 1 ? "Under a month" : `About ${months} ${months === 1 ? "month" : "months"}`;
}
