// Readings over a stretch of time: the closer log of a day where the background recorder kept one, and the ten-minute
// history everywhere else.

import { mainDriveSensor } from "../recorded";
import type { HistoryKey, HistoryPoint, ReadingUnit } from "../model";
import type { RecordingSample } from "../recordings";
import { median } from "../insights";
import { HISTORY_WINDOW_MS } from "../model";
import type { VisualData } from "./data";
import { VISUAL_POINTS, type LinesVisual, type Span, type VisualLine } from "./types";

export type Reads = Partial<Record<HistoryKey, number | null>>;
export interface ReadPoint extends Reads { t: number }

/** The measures Claude can ask for, with each one's readings in the order they're drawn: the last leads. */
export const MEASURES = {
  temperature: { unit: "temp", keys: ["cpu", "gpu"] },
  usage: { unit: "percent", keys: ["cpuLoad", "gpuLoad"] },
  fans: { unit: "rpm", keys: ["fan"] },
  memory: { unit: "percent", keys: ["mem"] },
  drive: { unit: "temp", keys: ["drive"] },
  motherboard: { unit: "temp", keys: ["board"] },
} as const satisfies Record<string, { unit: ReadingUnit; keys: readonly HistoryKey[] }>;
export type Measure = keyof typeof MEASURES;
export const isMeasure = (v: unknown): v is Measure => typeof v === "string" && Object.hasOwn(MEASURES, v);

export const readingName = (k: HistoryKey, laptop: boolean): string =>
  ({ cpu: "Processor", gpu: laptop ? "Graphics chip" : "Graphics card", cpuLoad: "Processor", gpuLoad: laptop ? "Graphics chip" : "Graphics card", fan: "Fastest fan", mem: "Memory in use", drive: "Drive", board: "Motherboard" })[k];

/** The background log's days that overlap a stretch. */
const daysOver = (d: VisualData, s: Span) => d.recordings.filter((r) => r.id.startsWith("bg-d-") && r.startedAt != null && r.startedAt < s.to && (r.finishedAt ?? r.endsAt ?? 0) > s.from);

/** The readings of a stretch, oldest first. */
export interface Stretch {
  points: ReadPoint[];
  /** The ten-minute windows wholly inside it. What a reading mostly was comes from these, as on the Games and Logs pages, so two stretches are always measured alike. */
  windows: readonly HistoryPoint[];
  /** The longest usual time between readings in any part of it. Drawn finer than this, a part read less often falls into loose points. */
  step: number;
}

/**
 * A ten-minute window holds the highest of its time, read every second or so; the day's log is closer in time but reads
 * less often. So the log gives the shape and each window's highest stays on it, and a peak here is the same figure the
 * Games and Logs pages show.
 */
export async function readStretch(d: VisualData, span: Span, history: readonly HistoryPoint[]): Promise<Stretch> {
  const windows = history.filter((p) => p.t >= span.from && p.t + HISTORY_WINDOW_MS <= span.to);
  const logs = await Promise.all(daysOver(d, span).map((r) => d.recording(r.id).catch(() => null)));
  const drive = mainDriveSensor(d.view);
  const fine = logs.map((l) => {
    const at = drive ? l?.sensors?.findIndex((s) => s.id === drive) ?? -1 : -1;
    return (l?.samples ?? []).filter((s) => s.t >= span.from && s.t < span.to).map((s) => fromSample(s, at));
  });
  const out = fine.flat().sort((a, b) => a.t - b.t);
  if (out.length <= windows.length) return { points: windows.map(fromHistory), windows, step: HISTORY_WINDOW_MS };
  let step = Math.max(...fine.filter((l) => l.length > 1).map(stepOf));
  for (const w of windows) {
    const inside = out.filter((p) => p.t >= w.t && p.t < w.t + HISTORY_WINDOW_MS);
    // A window the log has nothing in stays a point of its own.
    if (!inside.length) { out.push(fromHistory(w)); step = Math.max(step, HISTORY_WINDOW_MS); continue; }
    for (const k of PEAKS) {
      const high = w[k];
      if (high == null) continue;
      const top = inside.reduce((a, p) => ((p[k] ?? -Infinity) > (a[k] ?? -Infinity) ? p : a));
      if ((top[k] ?? -Infinity) < high) top[k] = high;
    }
    for (const k of MEANS) if (inside.every((p) => p[k] == null)) for (const p of inside) p[k] = w[k];
  }
  return { points: out.sort((a, b) => a.t - b.t), windows, step };
}
const PEAKS = ["cpu", "gpu", "fan", "drive", "board"] as const;
const MEANS = ["cpuLoad", "gpuLoad", "mem"] as const;
const fromHistory = (p: HistoryPoint): ReadPoint => ({ t: p.t, cpu: p.cpu, gpu: p.gpu, fan: p.fan, cpuLoad: p.cpuLoad, gpuLoad: p.gpuLoad, mem: p.mem, drive: p.drive, board: p.board });
const fromSample = (s: RecordingSample, drive: number): ReadPoint =>
  ({ t: s.t, cpu: s.cpu, gpu: s.gpu, fan: s.fan, cpuLoad: s.cpuLoad, gpuLoad: s.gpuLoad, mem: s.mem, ...(drive >= 0 ? { drive: s.all?.[drive] } : {}) });

const nums = (ps: readonly ReadPoint[], k: HistoryKey) => ps.flatMap((p) => (p[k] == null ? [] : [p[k]]));

/** A line's own figures. */
export function lineOf({ points, windows }: Stretch, k: HistoryKey, name: string, lead: boolean): VisualLine {
  const v = nums(points, k), usual = median(nums(windows, k)) ?? median(v);
  return { name, ...(lead ? { lead: true as const } : {}), high: v.length ? Math.round(v.reduce((a, b) => Math.max(a, b))) : null, usual: usual == null ? null : Math.round(usual) };
}

/** Where a line was highest. */
export function peakOf(points: readonly ReadPoint[], k: HistoryKey): { t: number; v: number } | undefined {
  let top: { t: number; v: number } | undefined;
  for (const p of points) { const v = p[k]; if (v != null && (!top || v > top.v)) top = { t: p.t, v: Math.round(v) }; }
  return top;
}

/** Points evenly apart, at most VISUAL_POINTS of them, each keeping its slice's highest values, so no peak is lost. */
export function thin({ points, step }: Stretch, keys: readonly HistoryKey[]): LinesVisual["points"] {
  if (!points.length) return [];
  const start = points[0].t, size = Math.max(step, (points[points.length - 1].t - start + 1) / VISUAL_POINTS), lead = keys[keys.length - 1];
  const slices = new Map<number, ReadPoint[]>();
  for (const p of points) { const i = Math.floor((p.t - start) / size); slices.set(i, [...(slices.get(i) ?? []), p]); }
  return [...slices.values()].map((slice) => {
    const at = slice.reduce((a, p) => ((p[lead] ?? -Infinity) > (a[lead] ?? -Infinity) ? p : a));
    return [at.t, ...keys.map((k) => { const v = nums(slice, k); return v.length ? Math.round(v.reduce((a, b) => Math.max(a, b))) : null; })];
  });
}

/** A break this long in the readings is said, since the chart leaves it empty. */
const GAP_MS = 2 * HISTORY_WINDOW_MS;
/** When nothing was recorded inside the stretch, longest breaks first, then in order. */
export function gapsIn(points: readonly { t: number }[], span: Span): Span[] {
  const at = [span.from, ...points.map((p) => p.t), span.to];
  const gaps = at.slice(1).flatMap((t, i) => (t - at[i] > GAP_MS ? [{ from: at[i], to: t }] : []));
  return gaps.sort((a, b) => b.to - b.from - (a.to - a.from)).slice(0, 3).sort((a, b) => a.from - b.from);
}

/** The usual time between two readings. */
const stepOf = (points: readonly { t: number }[]) => median(points.slice(1).map((p, i) => p.t - points[i].t)) ?? HISTORY_WINDOW_MS;

/**
 * Two stretches over each other, each counted from its own start, in steps both have readings for. A step holds the
 * highest reading in it; one a stretch skipped, inside a run of readings, is drawn straight through.
 */
export function overlay(a: Stretch, b: Stretch, k: HistoryKey): LinesVisual["points"] {
  const end = Math.max(a.points.at(-1)?.t ?? 0, b.points.at(-1)?.t ?? 0), step = Math.max(a.step, b.step, end / VISUAL_POINTS);
  const on = (ps: readonly ReadPoint[]) => {
    const out: (number | null)[] = Array.from({ length: Math.floor(end / step) + 1 }, () => null);
    for (const p of ps) { const v = p[k], i = Math.floor(p.t / step); if (v != null) out[i] = Math.max(out[i] ?? -Infinity, Math.round(v)); }
    let last = -1;
    out.forEach((v, i) => {
      if (v == null) return;
      if (last >= 0 && i - last > 1 && (i - last) * step <= GAP_MS) for (let j = last + 1; j < i; j++) out[j] = Math.round(out[last]! + ((v - out[last]!) * (j - last)) / (i - last));
      last = i;
    });
    return out;
  };
  const x = on(a.points), y = on(b.points);
  return x.map((v, i) => [Math.round(i * step), v, y[i]]);
}
