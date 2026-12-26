// The background log as the fan and power rules read it: each fan with the heat it answers, and the card's watts at work.
import { controlOf, runsLikePump } from "../fanRole";
import { chipSensorName, cpuLimit } from "../limits";
import { isSort } from "../sheet/readings";
import { weekFrom } from "../usualRange";
import { joinRecordings } from "../recorded";
import type { Recording, RecordingInfo, RecordingSample, SensorRef } from "../recordings";
import type { FanSample } from "./fanCurve";
import type { Facts } from "./facts";
import type { AdviceInput } from "./model";

/** The background log's days that reach into the last week: what the rules read fans and watts from. */
export const weekLogs = <T extends Pick<RecordingInfo, "id" | "finishedAt">>(list: readonly T[], now: number): T[] => list.filter((r) => r.id.startsWith("bg-d-") && (r.finishedAt ?? 0) >= weekFrom(now));
/** Those days as one log, for the rules. */
export const logOf = (days: readonly (Pick<Recording, "samples" | "sensors"> | null)[]): Pick<AdviceInput, "samples" | "sensors"> => joinRecordings(days.filter((d) => d !== null));

/** The dedicated graphics card's unit. Not the graphics inside a processor. */
export const cardOf = (l: Facts) => l.units("gpu").find((u) => !isSort("builtin", u.name));
export const isNvidia = (name: string) => isSort("nvidia", name);
export const isAmd = (name: string) => isSort("amd", name);

const values = (samples: readonly RecordingSample[], i: number) => samples.flatMap((s) => { const v = s.all?.[i]; return v == null ? [] : [{ s, v }]; });

/** Watts of a part at each sample where the card worked this hard, by its sensor's name. */
function wattsWhile(l: Facts, hw: SensorRef["hw"], name: RegExp, load: number): number[] {
  const { samples = [], sensors = [] } = l.input, card = cardOf(l), chip = card && chipSensorName(sensors, card.name);
  const i = sensors.findIndex((s) => s.hw === hw && s.type === "power" && name.test(s.name) && (hw !== "gpu" || s.hwName === chip));
  return i < 0 ? [] : values(samples, i).filter(({ s, v }) => (s.gpuLoad ?? 0) >= load && v > 0).map(({ v }) => v);
}
export const cardWatts = (l: Facts) => wattsWhile(l, "gpu", /^GPU (Package|Total|ASIC)$/, 90);
export const processorWatts = (l: Facts) => wattsWhile(l, "cpu", /package/i, 90);
/** The most the processor was seen drawing, whatever ran. */
export const processorMost = (l: Facts) => wattsWhile(l, "cpu", /package/i, 0).reduce((n, w) => Math.max(n, w), 0);

export type Heat = "cpu" | "gpu";
export interface FanLine { name: string; card: boolean; cpu: boolean; pump: boolean; /** What its curve is read against. */ heat: Heat; /** Its duty clearly moves with the processor's heat and not the card's. */ onlyProcessor: boolean; samples: FanSample[]; /** Its duty beside each part's heat, whichever it follows. */ beside: Record<Heat, [temp: number, duty: number][]> }

const PUMP = /(?<![a-z])(w_?)?pump(?![a-z])|(?<![a-z])aio(?![a-z])/i;

/** How closely two rows of figures move together, -1 to 1. */
function together(a: readonly number[], b: readonly number[]): number {
  const n = a.length, ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; ab += x * y; aa += x * x; bb += y * y; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

/** Every fan the log has with the duty it was set to. A fan whose board gives no duty is left out: a curve is set in duty. */
export function fansIn(l: Facts): FanLine[] {
  // Four rules ask, and a busy week takes a moment to go through.
  const was = lines.get(l) ?? readFans(l);
  lines.set(l, was);
  return was;
}
const lines = new WeakMap<Facts, FanLine[]>();
function readFans(l: Facts): FanLine[] {
  const { samples = [], sensors = [], pc } = l.input, card = cardOf(l), chip = card && chipSensorName(sensors, card.name);
  const own = sensors.filter((s) => (s.hw === "gpu" ? s.hwName === chip : s.hw === "board"));
  let carded = false;
  return own.filter((s) => s.type === "fan").flatMap((fan): FanLine[] => {
    const onCard = fan.hw === "gpu", control = controlOf(fan, own.filter((s) => s.type === "control" && s.hwName === fan.hwName));
    // A card's fans run together, so the first stands for them.
    if (!control || (onCard && carded)) return [];
    const at = sensors.indexOf(fan), set = sensors.indexOf(control);
    const rows = samples.flatMap((s) => { const rpm = s.all?.[at], duty = s.all?.[set]; return rpm == null || duty == null ? [] : [{ s, rpm, duty }]; });
    if (!rows.some((r) => r.rpm > 0)) return [];
    if (onCard) carded = true;
    const pull = pulls(rows), heat: Heat = onCard || pull.gpu - pull.cpu >= CLEARLY ? "gpu" : "cpu", turning = rows.map((r) => r.rpm).filter((r) => r > 0);
    const speeds = { min: turning.reduce((a, b) => Math.min(a, b)), max: turning.reduce((a, b) => Math.max(a, b)) };
    return [{
      name: fan.name, card: onCard, cpu: /\bcpu/i.test(fan.name.replace(/_/g, " ")), heat, onlyProcessor: pull.cpu >= 0.7 && pull.cpu - pull.gpu >= CLEARLY,
      pump: !onCard && (PUMP.test(fan.name) || pc.cooler?.pump === fan.name || runsLikePump({ rpm: speeds.min, ...speeds, duty: rows.reduce((n, r) => Math.min(n, r.duty), 100) })),
      beside: { cpu: besideHeat(rows, "cpu"), gpu: besideHeat(rows, "gpu") },
      samples: rows.flatMap(({ s, rpm, duty }) => {
        const temp = s[heat], gpu = s.gpuLoad ?? 0, load = onCard ? gpu : Math.max(gpu, s.cpuLoad ?? 0);
        return temp == null ? [] : [{ temp, duty, rpm, load }];
      }),
    }];
  });
}
const besideHeat = (rows: readonly { s: RecordingSample; duty: number }[], heat: Heat) => rows.flatMap(({ s, duty }): [number, number][] => { const t = s[heat]; return t == null ? [] : [[t, Math.round(duty)]]; });
/** How much closer a fan has to move with one heat than with the other for Rig to say which it follows. */
const CLEARLY = 0.1;

/**
 * How closely a fan's duty moves with each heat, while something ran. Rest is left out: both parts cool down together
 * then, so every fan would seem to follow both.
 */
function pulls(rows: readonly { s: RecordingSample; duty: number }[]): Record<Heat, number> {
  const busy = rows.filter(({ s }) => s.cpu != null && s.gpu != null && Math.max(s.cpuLoad ?? 0, s.gpuLoad ?? 0) >= 60), duty = busy.map((r) => r.duty);
  return busy.length < 2 ? { cpu: 0, gpu: 0 } : { cpu: together(duty, busy.map((r) => r.s.cpu!)), gpu: together(duty, busy.map((r) => r.s.gpu!)) };
}

/** The hottest the part got this week, °C: the ten-minute history holds highs the log's thinned days can miss. */
export function weekPeak(l: Facts, heat: Heat): number {
  const { samples = [], history = [], now } = l.input, from = weekFrom(now), top = (xs: readonly { t: number; cpu?: number | null; gpu?: number | null }[]) => xs.reduce((n, x) => (x.t >= from ? Math.max(n, x[heat] ?? 0) : n), 0);
  return Math.round(Math.max(top(samples), top(history)));
}

/** Where a part slows itself down, °C, by its own word. The card's is the temperature it holds itself to. */
export function slowsAt(l: Facts, heat: Heat): number | undefined {
  if (heat === "gpu") return l.number("gpu.limit.temp", cardOf(l));
  const cpu = l.units("cpu")[0];
  return cpu && (l.number("cpu.tjmax", cpu) ?? cpuLimit(cpu.name));
}
