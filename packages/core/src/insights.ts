// Turns recorded history into what the home screen's charts show: the week's
// temperatures per day, the week's evening sessions, and fan speed every six
// hours. Pure functions, so the desktop, the website and the demo agree.
//
// Days are the viewer's local days. The caller passes the clock and the time
// zone, so the same history reads the same way in tests and in any zone.

import { BUSY_LOAD, cpuLimit, gpuLimit, runsHot } from "./health";
import { asPlayed } from "./history";
import { HISTORY_WINDOW_MS, type HistoryPoint, type PC } from "./model";
import type { PCKind } from "./telemetry";

/** Minutes ahead of UTC at a given moment (60 for Paris in winter, -300 for New York). A function, so days stay whole across daylight saving changes. */
export type UtcOffset = (t: number) => number;

/** The time zone of whoever runs the code: the browser or the desktop app. */
export const viewerOffset: UtcOffset = (t) => -new Date(t).getTimezoneOffset();
export const fixedOffset = (minutes: number): UtcOffset => () => minutes;

export interface InsightContext {
  /** Milliseconds since epoch. The last day shown is the local day holding this moment. */
  now: number;
  offset: UtcOffset;
  kind: PCKind;
  /** Safe limits in °C, which decide when a session ran hot. */
  limits: { cpu: number; gpu: number; cpuGuess?: boolean; gpuGuess?: boolean };
  /** The processor's name. A chip built to run at its limit under load (cpuLimitByDesign) didn't run hot when it did. */
  cpu?: string;
}

/** What the context needs from a PC: its kind and its parts' safe limits. A PC fits as it is. */
export type InsightSubject = Pick<PC, "kind"> & { parts?: { cpu?: { limit?: number; limitGuess?: boolean; name?: string }; gpu?: { limit?: number; limitGuess?: boolean } } };

export function insightContext(pc: InsightSubject, now = Date.now(), offset = viewerOffset): InsightContext {
  return {
    now, offset, kind: pc.kind,
    limits: {
      cpu: pc.parts?.cpu?.limit ?? cpuLimit(""), gpu: pc.parts?.gpu?.limit ?? gpuLimit(""),
      // A figure Rig fills in, or one that's only usual for parts like it, is said as that.
      ...(pc.parts?.cpu?.limit == null || pc.parts.cpu.limitGuess ? { cpuGuess: true } : {}),
      ...(pc.parts?.gpu?.limit == null || pc.parts.gpu.limitGuess ? { gpuGuess: true } : {}),
    },
    ...(pc.parts?.cpu?.name ? { cpu: pc.parts.cpu.name } : {}),
  };
}

// ----- Local time -----

const HOUR = 36e5;
const DAY = 24 * HOUR;

/** The local wall clock as milliseconds, so local days and hours are plain division. */
const wall = (t: number, offset: UtcOffset) => t + offset(t) * 60_000;
const fromWall = (w: number, offset: UtcOffset) => w - offset(w - offset(w) * 60_000) * 60_000;
const dayIndex = (t: number, offset: UtcOffset) => Math.floor(wall(t, offset) / DAY);

/** The seven local day indexes ending with today, oldest first. */
const week = (ctx: InsightContext) => {
  const today = dayIndex(ctx.now, ctx.offset);
  return Array.from({ length: 7 }, (_, i) => today - 6 + i);
};

const inRange = (points: readonly HistoryPoint[], from: number, to: number) => points.filter((p) => p.t >= from && p.t < to);

/** The readings `pick` finds, without the gaps. */
export const values = (points: readonly HistoryPoint[], pick: (p: HistoryPoint) => number | null | undefined) =>
  points.map(pick).filter((v): v is number => v != null);

/** The middle reading, rounded to a whole °C, so one spike doesn't move it. Null without readings. */
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
}

export const highest = (xs: number[]) => (xs.length ? Math.round(Math.max(...xs)) : null);

// ----- Temperatures -----

/**
 * The part the typical and peak figures describe. The graphics card on a
 * desktop that reported one this week; the processor on a laptop, or on a
 * desktop without graphics card readings.
 */
export type TempSubject = "gpu" | "cpu";

/** One local day, in whole °C. A figure is null when the day has no reading it can come from. */
export interface DayTemps {
  /** Local midnight that starts the day, milliseconds since epoch. Format it with Intl in the viewer's zone. */
  day: number;
  /** The subject's median while nothing heavy ran. */
  idle: number | null;
  /** The subject's median while a game or heavy load ran. */
  typical: number | null;
  /** The subject's highest reading of the day. */
  peak: number | null;
  /** The subject ran hot that day (hotAt), as an evening does. */
  hot: boolean;
}

export interface WeekTemps {
  subject: TempSubject;
  /** Seven local days, oldest first, the last one today. Days without history have every figure null. */
  days: DayTemps[];
  /** The highest peak of the seven days. */
  peak: number | null;
}

/** The graphics card on a desktop whose points report one, otherwise the processor. */
export const tempSubject = (points: readonly HistoryPoint[], kind: PCKind): TempSubject =>
  kind === "tower" && points.some((p) => p.gpu != null) ? "gpu" : "cpu";

export function weekTemps(points: readonly HistoryPoint[], ctx: InsightContext): WeekTemps {
  const days = week(ctx);
  const span = inRange(points, fromWall(days[0] * DAY, ctx.offset), ctx.now + 1);
  const subject = tempSubject(span, ctx.kind);
  const read = (p: HistoryPoint) => p[subject];
  const out = days.map((d): DayTemps => {
    const day = fromWall(d * DAY, ctx.offset);
    const pts = span.filter((p) => dayIndex(p.t, ctx.offset) === d);
    return {
      day,
      // The same part's own idle, so a day's range never runs from one part to another.
      idle: median(values(pts.filter((p) => !p.busy), read)),
      typical: median(values(pts.filter((p) => p.busy), read)),
      peak: highest(values(pts, read)),
      hot: pts.some((p) => hotAt(p, subject, ctx)),
    };
  });
  return { subject, days: out, peak: highest(out.map((d) => d.peak).filter((v): v is number => v != null)) };
}

// ----- Evenings -----

/**
 * hot: the processor or graphics card came within HOT_MARGIN °C of its safe limit.
 * played: a game ran and nothing came near its limit.
 * background: the PC was busy without a game (an update, an export, a download) and stayed cool.
 */
export type SessionKind = "played" | "hot" | "background";

/**
 * One game's stretch in one evening (gameRuns), or a stretch the PC was busy
 * with no game. A block is only ever as long as what it names ran: what kept
 * the PC busy before or after a game is a block of its own, and a break longer
 * than one window splits the game's. Windows of Windows' own screens, like the
 * lock screen, are no game. A day's play opens at 6 PM
 * for its evening or 6 AM for the whole day (`PlayFrom`) and runs to 6 AM the
 * next morning, so a session past midnight stays with the day it started in,
 * and one already running when the day opens counts from then.
 */
export interface EveningSession {
  /** The stretch's first and last moment, milliseconds since epoch, before clipping to the evening. */
  from: number;
  to: number;
  /** Hours after the day opened (WeekEvenings.opens) that the session reached it: 0 when it was already running then. */
  start: number;
  /** Hours after the day opened that it ended, or the day closed on it. A block is drawn from `start` to here. */
  end: number;
  /** Hours of the session inside the day, as every page counts them (countedHours). */
  hours: number;
  /** The game that ran, or null when none did. */
  game: string | null;
  kind: SessionKind;
}

export interface EveningDay {
  /** Local midnight that starts the day whose evening this is. */
  day: number;
  /** Oldest first. Empty when the PC was quiet or off that evening. */
  sessions: EveningSession[];
  /** Rig has readings from then, so no sessions means nothing ran. Without them Rig can't tell. */
  read?: boolean;
}

export interface WeekEvenings {
  /** The hour each day's play is counted from: 18 for evenings, 6 for the whole day. It runs to 6 AM the next morning. */
  opens: PlayFrom;
  /** Seven local days, oldest first, the last one today. */
  days: EveningDay[];
  /** Hours a game ran: the Games page's figure for the same days (gameLibrary). Breaks and work without a game are left out. */
  hours: number;
}

/** Where a day's play starts: the evening, from 6 PM, or the whole day, from 6 AM. */
export type PlayFrom = 18 | 6;
/** Every day's play ends at 6 AM the next morning, so a late night stays with the day it started in. */
const DAY_CLOSES = 24 + 6;

/** When the week's play starts: 6 AM on the first of its seven days, as every day's play does. Hours played this week count from here, on every page. */
export const playWeekFrom = (ctx: Pick<InsightContext, "now" | "offset">): number => fromWall((dayIndex(ctx.now, ctx.offset) - 6) * DAY + (DAY_CLOSES - 24) * HOUR, ctx.offset);

/** The points of this week's play, for figures said to be "this week". */
export const playWeek = (points: readonly HistoryPoint[], ctx: Pick<InsightContext, "now" | "offset">): HistoryPoint[] => {
  const from = playWeekFrom(ctx);
  return points.filter((p) => p.t >= from);
};

/**
 * The hours a stretch counts for, on every page: whole minutes under an hour and tenths from there, as they're written.
 * Rounded here, once, so the figures on screen add up to the totals beside them.
 */
export const countedHours = (ms: number) => (ms < HOUR ? Math.round(ms / 60_000) / 60 : Math.round((ms / HOUR) * 10) / 10);

/** One game's stretch: when it ran, and the hours it counts for. */
export interface GameRun { name: string; from: number; to: number; hours: number; points: HistoryPoint[] }

/** Each game's stretches, a missed window inside one included, another game's never: what every count of hours played adds up. */
export function gameRuns(points: readonly HistoryPoint[], now: number): GameRun[] {
  const names = [...new Set(points.map((p) => p.game ?? null).filter((g): g is string => !!g))];
  return names.flatMap((name) => windowRuns(points, (p) => p.game === name, (p) => !!p.game).map((run) => {
    const from = run[0].t, to = Math.min(run[run.length - 1].t + HISTORY_WINDOW_MS, now);
    return { name, from, to, hours: countedHours(to - from), points: run };
  }));
}

/** Hours by game, most played first. */
export function sumPlay(list: readonly { name: string; hours: number }[]): { name: string; hours: number }[] {
  const by = new Map<string, number>();
  for (const x of list) by.set(x.name, (by.get(x.name) ?? 0) + x.hours);
  return [...by].map(([name, hours]) => ({ name, hours })).sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
}

/** What was played in some sessions, most played first. */
export const playOf = (sessions: readonly EveningSession[]): { name: string; hours: number }[] => sumPlay(sessions.flatMap((s) => (s.game ? [{ name: s.game, hours: s.hours }] : [])));

/**
 * The windows `keep` picks, oldest first, grouped into stretches: each window joins the last when at most one other window
 * lies between them, and not one that `ends` a stretch.
 */
function windowRuns(points: readonly HistoryPoint[], keep: (p: HistoryPoint) => boolean, ends: (p: HistoryPoint) => boolean): HistoryPoint[][] {
  const runs: HistoryPoint[][] = [];
  let run: HistoryPoint[] = [];
  /** The last window since the run's own that ends a stretch. */
  let end = -Infinity;
  for (const p of [...points].sort((a, b) => a.t - b.t)) {
    if (!keep(p)) { if (ends(p)) end = p.t; continue; }
    const last = run[run.length - 1], missed = last ? p.t - (last.t + HISTORY_WINDOW_MS) : 0;
    if (last && (missed > HISTORY_WINDOW_MS || (missed > HISTORY_WINDOW_MS / 2 && end > last.t))) { runs.push(run); run = []; }
    run.push(p);
  }
  if (run.length) runs.push(run);
  return runs;
}

/**
 * The processor or graphics card came within HOT_MARGIN °C of its safe limit in any of the windows. A processor built
 * to run at its limit, working hard at the time, is running as built, as Part by part says, so it doesn't count.
 */
export const ranHot = (points: readonly HistoryPoint[], ctx: Pick<InsightContext, "limits" | "kind" | "cpu">) =>
  points.some((p) => hotAt(p, "gpu", ctx) || hotAt(p, "cpu", ctx));

/** How hard the processor worked in a window: its load, or BUSY_LOAD for a busy window recorded without one. */
export const cpuLoadThen = (p: HistoryPoint) => p.cpuLoad ?? (p.busy ? BUSY_LOAD : null);

/** ranHot for one part in one window. */
export const hotAt = (p: HistoryPoint, part: TempSubject, ctx: Pick<InsightContext, "limits" | "kind" | "cpu">) =>
  part === "gpu" ? runsHot(p.gpu, ctx.limits.gpu, { guess: ctx.limits.gpuGuess })
    : runsHot(p.cpu, ctx.limits.cpu, { guess: ctx.limits.cpuGuess, cpu: ctx.cpu, kind: ctx.kind, load: cpuLoadThen(p) });

function sessionKind(points: readonly HistoryPoint[], game: string | null, ctx: InsightContext): SessionKind {
  return ranHot(points, ctx) ? "hot" : game ? "played" : "background";
}

export function weekEvenings(points: readonly HistoryPoint[], ctx: InsightContext, opens: PlayFrom = 18): WeekEvenings {
  const past = playWeek(points, ctx).filter((p) => p.t <= ctx.now).map(asPlayed);
  // What kept the PC busy with no game on screen, up to where a game starts and from where it ends.
  const work = windowRuns(past, (p) => p.busy && !p.game, (p) => !!p.game)
    .map((run) => ({ name: null, from: run[0].t, to: Math.min(run[run.length - 1].t + HISTORY_WINDOW_MS, ctx.now), points: run }));
  const runs = [...gameRuns(past, ctx.now), ...work].sort((a, b) => a.from - b.from);
  const days = week(ctx).map((d): EveningDay => {
    const open = fromWall(d * DAY + opens * HOUR, ctx.offset);
    const close = fromWall(d * DAY + DAY_CLOSES * HOUR, ctx.offset);
    const sessions = runs.flatMap(({ name: game, from, to, points: run }): EveningSession[] => {
      const a = Math.max(from, open), b = Math.min(to, close);
      if (b <= a) return [];
      const inside = run.filter((p) => p.t + HISTORY_WINDOW_MS > a && p.t < b);
      return [{ from, to, start: (a - open) / HOUR, end: (b - open) / HOUR, hours: countedHours(b - a), game, kind: sessionKind(inside, game, ctx) }];
    });
    return { day: fromWall(d * DAY, ctx.offset), sessions, read: past.some((p) => p.t + HISTORY_WINDOW_MS > open && p.t < close) };
  });
  const hours = days.flatMap((d) => playOf(d.sessions)).reduce((n, g) => n + g.hours, 0);
  return { opens, days, hours };
}

// ----- Fans -----

/** One six-hour slice, starting at local midnight, 6 AM, noon or 6 PM. */
export interface FanColumn {
  /** Start of the slice, milliseconds since epoch. */
  from: number;
  /** The fastest fan speed any window in the slice recorded, in rpm. Null when none recorded one. */
  rpm: number | null;
  /** rpm against FanTrend.scale, from 0 to 1. Null with rpm. */
  level: number | null;
}

export interface FanTrend {
  /** Oldest first. The last column is the slice holding now, still filling. */
  columns: FanColumn[];
  /** The rpm a level of 1 stands for: the fastest column shown. Null when no column has a speed. */
  scale: number | null;
}

const SLICE = 6 * HOUR;

/** Fan speed per six-hour slice, the newest last. 16 columns cover the last four days. */
export function fanTrend(points: readonly HistoryPoint[], ctx: InsightContext, columns = 16): FanTrend {
  const last = Math.floor(wall(ctx.now, ctx.offset) / SLICE);
  const slices = Array.from({ length: columns }, (_, i) => last - columns + 1 + i);
  const rpms = slices.map((s) => highest(values(inRange(points, fromWall(s * SLICE, ctx.offset), fromWall((s + 1) * SLICE, ctx.offset)), (p) => p.fan)));
  const scale = highest(rpms.filter((v): v is number => v != null));
  return {
    scale,
    columns: slices.map((s, i) => ({
      from: fromWall(s * SLICE, ctx.offset),
      rpm: rpms[i],
      level: rpms[i] == null || !scale ? null : rpms[i]! / scale,
    })),
  };
}
