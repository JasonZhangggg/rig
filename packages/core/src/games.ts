// The games a PC ran, from recorded history: how long and how often each one
// played, and how warm the graphics card (or the processor) ran while it did.
// Pure, like the home charts, so the desktop, the website and the demo agree.

import { gameRuns, highest, median, ranHot, tempSubject, values, type InsightContext, type TempSubject, hotAt } from "./insights";
import { asPlayed } from "./history";
import type { HistoryPoint } from "./model";
import { GRAPHICS_DLL, moduleOf } from "./diagnose";
import { isGameExe } from "./logHistory";
import { oneEach } from "./oneEach";
import { appOf, type PCEvent } from "./recordings";

const HOUR = 36e5;

/** A game's figures are compared with the others' only when both sides have at least this many windows (an hour). */
export const COMPARE_MIN_WINDOWS = 6;
/** A game runs hotter or cooler than the others when its typical temperature differs by at least this many °C. */
export const COMPARE_MIN_DIFF = 4;
/** Recent sessions run warmer than earlier ones when their typical temperatures differ by at least this many °C. */
export const WARMING_MIN_DIFF = 3;
/** The warming note compares the earliest and latest sessions, so it needs at least this many. */
export const WARMING_MIN_SESSIONS = 4;

/** One sitting: the game's windows joined across at most one window without it. */
export interface GameSession {
  /** First and last moment, milliseconds since epoch. */
  from: number;
  to: number;
  hours: number;
  /** The subject's median and highest reading in the session, in whole °C. */
  typical: number | null;
  peak: number | null;
  /** The processor or graphics card came within HOT_MARGIN °C of its safe limit. */
  hot: boolean;
  /** The session's history windows, oldest first, for its chart. */
  points: HistoryPoint[];
}

/** Something worth saying about a game, only when the history backs it up. */
export type GameNote =
  /** Its typical temperature against the other games' put together. */
  | { kind: "hotter" | "cooler"; by: number }
  /** Its hottest moment came within HOT_MARGIN °C of the safe limit. `under` is negative when it went over. */
  | { kind: "near-limit"; at: number; peak: number; under: number }
  /** The latest sessions ran warmer than the earliest ones. */
  | { kind: "warming"; by: number };

export interface GameStats {
  name: string;
  hours: number;
  /** Oldest first. */
  sessions: GameSession[];
  /** When the latest session ended, milliseconds since epoch. */
  lastPlayed: number;
  /** The subject's median and highest reading across every session, in whole °C. */
  typical: number | null;
  peak: number | null;
  /** When the peak was read: the start of its window. */
  peakAt: number | null;
  /** °C between the peak and the safe limit. Negative when the peak went over. */
  headroom: number | null;
  notes: GameNote[];
}

export interface GameLibrary {
  subject: TempSubject;
  /** The subject's safe limit, °C. */
  limit: number;
  /** The limit is only usual for parts like it, not its own, so no game ran near it. */
  limitGuess?: boolean;
  /** Most played first. */
  games: GameStats[];
  /** Hours of every game together. */
  hours: number;
}

/** How often a game crashed or stopped responding since a moment, as Windows logged it, and how many of those were in the graphics driver. Null when it didn't. */
export function gameCrashes(events: readonly PCEvent[], name: string, since: number): { n: number; graphics: number; last: PCEvent } | null {
  const mine = oneEach(events).filter((e) => e.kind === "crash" && /^application (error|hang)$/i.test(e.source) && e.t >= since && !!appOf(e) && isGameExe(appOf(e)!, name));
  return mine.length ? { n: mine.length, graphics: mine.filter((e) => GRAPHICS_DLL.test(moduleOf(e.message) ?? "")).length, last: mine[0] } : null;
}

/** What cleaning the dust out gained: the game played most on both sides of it, at the same load as before, how warm it ran then and since. */
export interface CleanGain { game: string; part: TempSubject; before: number; after: number }
/** Both sides need an hour of the same game, and only the month before counts as before. Null until there's enough. */
export function cleanGain(points: readonly HistoryPoint[], cleanedAt: number, now: number, ctx: Pick<InsightContext, "kind">): CleanGain | null {
  const DAYS = 30 * 24 * HOUR;
  const play = points.filter((p) => p.game && p.t <= now && Math.abs(p.t - cleanedAt) <= DAYS), part = tempSubject(play, ctx.kind);
  const all = [...new Set(play.map((p) => p.game!))].map((game) => {
    const of = play.filter((p) => p.game === game && p[part] != null), side = (after: boolean) => of.filter((p) => (p.t > cleanedAt) === after).map((p) => p[part]!);
    return { game, before: side(false), after: side(true) };
  }).filter((g) => g.before.length >= COMPARE_MIN_WINDOWS && g.after.length >= COMPARE_MIN_WINDOWS).sort((a, b) => b.after.length - a.after.length);
  const g = all[0];
  return g ? { game: g.game, part, before: Math.round(median(g.before)!), after: Math.round(median(g.after)!) } : null;
}

/** Every game in the points, most played first. Pass the points of the range to describe; points after ctx.now are left out. */
export function gameLibrary(points: readonly HistoryPoint[], ctx: InsightContext): GameLibrary {
  const past = points.filter((p) => p.t <= ctx.now).map(asPlayed);
  const subject = tempSubject(past, ctx.kind);
  const limit = ctx.limits[subject], guess = ctx.limits[`${subject}Guess`];
  const read = (p: HistoryPoint) => p[subject];
  const runs = gameRuns(past, ctx.now);

  const games = [...new Set(runs.map((r) => r.name))].map((name): GameStats => {
    const sessions = runs.filter((r) => r.name === name).map(({ from, to, points: run }): GameSession => {
      return { from, to, hours: (to - from) / HOUR, typical: median(values(run, read)), peak: highest(values(run, read)), hot: ranHot(run, ctx), points: run };
    });
    const mine = sessions.flatMap((s) => s.points);
    const peakPoint = mine.reduce<HistoryPoint | null>((b, p) => (read(p) != null && (!b || read(p)! > read(b)!) ? p : b), null);
    const peak = peakPoint ? Math.round(read(peakPoint)!) : null;
    return {
      name,
      hours: sessions.reduce((n, s) => n + s.hours, 0),
      sessions,
      lastPlayed: sessions[sessions.length - 1].to,
      typical: median(values(mine, read)),
      peak,
      peakAt: peakPoint?.t ?? null,
      headroom: peak == null ? null : limit - peak,
      notes: [],
    };
  });

  for (const g of games) g.notes = notesFor(g, games, read, limit, (p) => hotAt(p, subject, ctx));
  games.sort((a, b) => b.hours - a.hours || b.lastPlayed - a.lastPlayed);
  return { subject, limit, ...(guess ? { limitGuess: true } : {}), games, hours: games.reduce((n, g) => n + g.hours, 0) };
}

function notesFor(g: GameStats, all: GameStats[], read: (p: HistoryPoint) => number | null, limit: number, hot: (p: HistoryPoint) => boolean): GameNote[] {
  const notes: GameNote[] = [];
  const mine = values(g.sessions.flatMap((s) => s.points), read);
  const others = values(all.filter((o) => o !== g).flatMap((o) => o.sessions.flatMap((s) => s.points)), read);
  if (mine.length >= COMPARE_MIN_WINDOWS && others.length >= COMPARE_MIN_WINDOWS) {
    const diff = median(mine)! - median(others)!;
    if (Math.abs(diff) >= COMPARE_MIN_DIFF) notes.push({ kind: diff > 0 ? "hotter" : "cooler", by: Math.abs(diff) });
  }
  if (g.peak != null && g.peakAt != null && g.sessions.some((s) => s.points.some(hot))) notes.push({ kind: "near-limit", at: g.peakAt, peak: g.peak, under: limit - g.peak });
  const typicals = g.sessions.map((s) => s.typical).filter((v): v is number => v != null);
  if (typicals.length >= WARMING_MIN_SESSIONS) {
    const half = Math.floor(typicals.length / 2);
    const diff = median(typicals.slice(-half))! - median(typicals.slice(0, half))!;
    if (diff >= WARMING_MIN_DIFF) notes.push({ kind: "warming", by: diff });
  }
  return notes;
}
