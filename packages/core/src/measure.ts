// Did a change make the PC lighter? Rig compares the week before a change with the time since the first start after it,
// from what it already keeps: the history's 10-minute windows (memory in use, how hard the processor worked) and the
// starts Windows timed (boot.ts). Only changes meant to lighten the PC are measured: background apps, services,
// scheduled tasks and startup apps. Nothing is run to measure; it's read from what's already recorded.

import { bootsBetween, durationWords, type BootTime } from "./boot";
import type { Change } from "./client";
import type { HistoryPoint } from "./model";
import { recipeCommand, RECIPES } from "./shorthand";

/** How far back from the change, and forward from the first start after it, Rig looks. */
export const MEASURE_DAYS = 7;
/** Quiet 10-minute windows needed on each side: three hours of the PC on, with no game or heavy load. */
export const MEASURE_MIN_WINDOWS = 18;
/** Starts Windows timed, needed on each side to compare start times. */
export const MEASURE_MIN_BOOTS = 2;
/**
 * Differences smaller than these are noise: memory in percentage points, processor in points and as a share, start time
 * in ms and as a share. Readings are compared as whole numbers, the way the website keeps them, so the app and the site
 * agree; the points allow for that rounding (up to 1 point between two middle values) on top of the noise itself.
 */
export const MEASURE_NOISE = { memPoints: 3, cpuPoints: 2.5, cpuShare: 0.15, bootMs: 3000, bootShare: 0.1 } as const;

export type MeasureKey = "memory" | "cpu" | "boot";

/** One thing compared. `change` is "less" when the PC got lighter (less memory, less processor, a faster start). */
export interface MeasureLine { key: MeasureKey; before: number; after: number; change: "less" | "more" | "same" }

export type Measure =
  /** Not enough recorded since the change yet. */
  | { status: "waiting"; text: string }
  /** Rig wasn't recording enough before the change, so there's nothing to compare with. */
  | { status: "noBefore"; text: string }
  | { status: "done"; verdict: "lighter" | "same" | "heavier" | "mixed"; lines: MeasureLine[]; text: string };

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Registry keys that recipes marked `measure` write, so a command that wrote one is measured too. */
const MEASURED_KEYS: ReadonlySet<string> = new Set(RECIPES.filter((r) => r.measure).flatMap((r) => {
  const p = Object.values(r.params)[0] as { values?: string[] } | undefined;
  const value = p?.values?.[0];
  if (!value) return [];
  const cmd = recipeCommand({ kind: "recipe", id: r.id, params: { [Object.keys(r.params)[0]]: value } });
  // A policy an earlier Rig set for the same thing counts too.
  return typeof cmd === "string" ? [] : [...cmd.touches.flatMap((t) => (t.kind === "registry" ? [t.key.toLowerCase()] : [])), ...(r.own?.forEveryone ? [r.own.key.toLowerCase()] : [])];
}));

/** A change meant to lighten the PC: a startup app, a service, a scheduled task, or a background recipe. */
export function measurable(c: Change): boolean {
  return c.applied.some((a) => {
    if (a.step.kind === "fix") return a.step.call.kind === "startup.app";
    if (a.step.kind !== "command") return false;
    return a.step.cmd.touches.some((t) => t.kind === "service" || t.kind === "task" || (t.kind === "registry" && MEASURED_KEYS.has(t.key.toLowerCase())));
  });
}

const quiet = (h: readonly HistoryPoint[], from: number, to: number) => h.filter((p) => p.t >= from && p.t < to && !p.busy);

function line(key: MeasureKey, before: number, after: number): MeasureLine {
  const d = after - before;
  const big = key === "memory" ? Math.abs(d) >= MEASURE_NOISE.memPoints
    : key === "cpu" ? Math.abs(d) >= MEASURE_NOISE.cpuPoints && Math.abs(d) >= before * MEASURE_NOISE.cpuShare
    : Math.abs(d) >= Math.max(MEASURE_NOISE.bootMs, before * MEASURE_NOISE.bootShare);
  return { key, before, after, change: !big ? "same" : d < 0 ? "less" : "more" };
}

const pts = (n: number) => `${Math.round(Math.abs(n))}%`;

function phrase(l: MeasureLine, word: string, desktop: boolean): string {
  const d = l.after - l.before;
  if (l.key === "memory") return `the ${word} uses about ${pts(d)} ${d < 0 ? "less" : "more"} of its memory when it's quiet`;
  if (l.key === "cpu") return `the processor works about ${pts(d)} ${d < 0 ? "less" : "more"} in the background`;
  // Whole starts are compared when a start on either side has no time to the desktop, so it says "to start" then.
  return `Windows takes about ${durationWords(Math.abs(d))} ${d < 0 ? "less" : "more"} ${desktop ? "to reach the desktop" : "to start"}`;
}

const join = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/**
 * The stretch that counts as after a change, and its timed starts, oldest first. It begins at the first start Windows
 * timed after the change, since what lightens a PC takes hold then; without timed starts, a day after the change.
 * `from` is null while Windows times starts and there hasn't been one since.
 */
export function afterChange(c: Change, boots: readonly BootTime[] | undefined, now: number): { from: number | null; until: number; boots: BootTime[] } {
  const at = Date.parse(c.at);
  // Windows times a start once it settles, after the desktop shows, so a start counts as after the change only when it
  // began after it. Time after a Windows update put the change back (its drift note) doesn't count as after.
  const until = Math.min(now, c.drift ? Date.parse(c.drift.at) : Infinity);
  const since = bootsBetween(boots, at, until).filter((b) => b.t - b.ms >= at).sort((a, b) => a.t - b.t);
  return { from: since[0]?.t ?? (boots?.length ? null : at + 864e5), until, boots: since };
}

/** What changed since `c`, from the PC's history and timed starts. `word` is PC or laptop, for the words. */
export function measureChange(c: Change, history: readonly HistoryPoint[], boots: readonly BootTime[] | undefined, now: number, word = "PC"): Measure {
  const at = Date.parse(c.at), span = MEASURE_DAYS * 864e5;
  const before = quiet(history, at - span, at);
  const { from, until, boots: afterBoots } = afterChange(c, boots, now);
  if (before.length < MEASURE_MIN_WINDOWS) return { status: "noBefore", text: "Rig wasn't on long enough in the week before this change to compare." };
  if (from == null) return { status: "waiting", text: `Rig compares once you've restarted and used the ${word} for a few hours.` };
  const after = quiet(history, from, Math.min(until, from + span));
  if (after.length < MEASURE_MIN_WINDOWS) return { status: "waiting", text: `Rig compares once you've used the ${word} for a few hours since the change.` };

  const lines: MeasureLine[] = [];
  const mem = (h: HistoryPoint[]) => h.flatMap((p) => (p.mem != null ? [Math.round(p.mem)] : []));
  const cpu = (h: HistoryPoint[]) => h.flatMap((p) => (p.cpuLoad != null ? [Math.round(p.cpuLoad)] : []));
  const [mb, ma] = [mem(before), mem(after)];
  if (mb.length >= MEASURE_MIN_WINDOWS && ma.length >= MEASURE_MIN_WINDOWS) lines.push(line("memory", median(mb), median(ma)));
  const [cb, ca] = [cpu(before), cpu(after)];
  if (cb.length >= MEASURE_MIN_WINDOWS && ca.length >= MEASURE_MIN_WINDOWS) lines.push(line("cpu", median(cb), median(ca)));
  const bb = bootsBetween(boots, at - span, at), ba = afterBoots.slice(0, 10);
  // Time to the desktop when every start on both sides has it, else the whole start, so the two sides are alike.
  const both = [...bb, ...ba].every((x) => x.mainMs != null);
  const desk = (b: BootTime[]) => b.map((x) => (both ? x.mainMs! : x.ms));
  if (bb.length >= MEASURE_MIN_BOOTS && ba.length >= MEASURE_MIN_BOOTS) lines.push(line("boot", median(desk(bb)), median(desk(ba))));
  if (!lines.length) return { status: "noBefore", text: "Rig doesn't have the readings it needs to compare this change." };

  const less = lines.filter((l) => l.change === "less"), more = lines.filter((l) => l.change === "more");
  const verdict = less.length && more.length ? "mixed" : less.length ? "lighter" : more.length ? "heavier" : "same";
  const text = verdict === "same" ? "Rig sees no clear difference since this change."
    : verdict === "lighter" ? `Since this change, ${join(less.map((l) => phrase(l, word, both)))}.`
    : verdict === "heavier" ? `Since this change, ${join(more.map((l) => phrase(l, word, both)))}. Undo puts it back.`
    : `Since this change, ${join(less.map((l) => phrase(l, word, both)))}, but ${join(more.map((l) => phrase(l, word, both)))}.`;
  return { status: "done", verdict, lines, text };
}
