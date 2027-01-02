// How one fan answered heat, from the background log: what it was set to and how fast it turned at each temperature of the
// part it cools. The board's fans go by the processor, the card's by the card. Only what was seen: nothing outside it.
import { controlOf } from "./fanRole";
import type { HistoryPoint } from "./model";
import type { Recording } from "./recordings";

export interface FanStep { temp: number; rpm: number; /** Percent, where the board says what it sets. */ duty?: number }
export interface FanHeat {
  heat: "cpu" | "gpu";
  /** The usual speed in each 5° of heat, coolest first. */
  line: FanStep[];
  /** Every different reading behind the line, thinned. */
  dots: FanStep[];
  /** Where the part sat in games, and how fast the fan turned there. */
  game?: { low: number; high: number; rpm: number };
  /** The slowest and the fastest it was seen, rpm. */
  least: number;
  most: number;
  /** It has stopped and started again before, so standing still is something it does. */
  rests: boolean;
}

const BAND = 5, ENOUGH = 3, DOTS = 160;
const quantile = (sorted: readonly number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
const middle = (xs: readonly number[]) => quantile([...xs].sort((a, b) => a - b), 0.5);

/** `fan` is the sensor's own id. Undefined with too little of the log to draw: under three bands of heat. */
export function fanHeat(logs: readonly Pick<Recording, "samples" | "sensors">[], fan: string, onCard: boolean): FanHeat | undefined {
  const heat = onCard ? "gpu" as const : "cpu" as const;
  const seen: (FanStep & { game: boolean })[] = [];
  let was = 0, stopped = false, rests = false;
  for (const { samples, sensors = [] } of logs) {
    const at = sensors.findIndex((s) => s.id === fan);
    if (at < 0) continue;
    const own = sensors[at], control = controlOf(own, sensors.filter((s) => s.type === "control" && s.hw === own.hw && s.hwName === own.hwName)), set = control ? sensors.indexOf(control) : -1;
    for (const s of samples) {
      const rpm = s.all?.[at], temp = s[heat], duty = set < 0 ? undefined : s.all?.[set];
      if (rpm == null) continue;
      if (rpm > 0) { if (stopped) rests = true; stopped = false; } else if (was > 0) stopped = true;
      was = rpm;
      if (temp != null) seen.push({ temp, rpm, ...(duty != null ? { duty } : {}), game: !!s.game });
    }
  }
  const bands = new Map<number, typeof seen>();
  for (const s of seen) { const k = Math.floor(s.temp / BAND); const b = bands.get(k); if (b) b.push(s); else bands.set(k, [s]); }
  const line = [...bands].filter(([, b]) => b.length >= ENOUGH).sort(([a], [b]) => a - b).map(([, b]): FanStep => {
    const duties = b.flatMap((s) => (s.duty === undefined ? [] : [s.duty]));
    return { temp: middle(b.map((s) => s.temp)), rpm: Math.round(middle(b.map((s) => s.rpm))), ...(duties.length === b.length ? { duty: Math.round(middle(duties)) } : {}) };
  });
  if (line.length < 3) return undefined;
  const played = seen.filter((s) => s.game), hot = played.map((s) => s.temp).sort((a, b) => a - b);
  const low = Math.round(quantile(hot, 0.25)), high = Math.round(quantile(hot, 0.75)), then = played.filter((s) => s.temp >= low && s.temp <= high);
  const from = line[0].temp, to = line[line.length - 1].temp;
  const apart = new Map(seen.filter((s) => s.temp >= from && s.temp <= to).map(({ game: _, ...s }) => [`${Math.round(s.temp)} ${Math.round((s.duty ?? s.rpm / 20) / 2)}`, s]));
  const all = [...apart.values()], every = Math.ceil(all.length / DOTS);
  return {
    heat, line, dots: all.filter((_, i) => i % every === 0),
    ...(then.length >= ENOUGH ? { game: { low, high, rpm: Math.round(middle(then.map((s) => s.rpm))) } } : {}),
    least: Math.round(seen.reduce((n, s) => Math.min(n, s.rpm), Infinity)), most: Math.round(seen.reduce((n, s) => Math.max(n, s.rpm), 0)), rests,
  };
}

/** The same from the kept history, which has only the board's fastest fan and no setting: for a PC with no log. */
export function fastestFanHeat(steps: readonly { temp: number; rpm: number }[], points: readonly HistoryPoint[]): FanHeat {
  const line = steps.map((s) => ({ ...s })), dots = points.flatMap((p) => (p.cpu != null && p.boardFan ? [{ temp: p.cpu, rpm: p.boardFan }] : [])), from = line[0].temp, to = line[line.length - 1].temp;
  return { heat: "cpu", line, dots: dots.filter((d) => d.temp >= from && d.temp <= to), least: Math.round(dots.reduce((n, d) => Math.min(n, d.rpm), Infinity)), most: Math.round(dots.reduce((n, d) => Math.max(n, d.rpm), 0)), rests: false };
}

/** What the fan was set to and turned at around a temperature, between the steps either side. Held at the ends of what was seen. */
export function fanAt(line: readonly FanStep[], temp: number): FanStep {
  const i = line.findIndex((s) => s.temp >= temp);
  if (i <= 0) return { ...line[i < 0 ? line.length - 1 : 0], temp };
  const a = line[i - 1], b = line[i], k = (temp - a.temp) / (b.temp - a.temp), mix = (x: number, y: number) => Math.round(x + (y - x) * k);
  return { temp, rpm: mix(a.rpm, b.rpm), ...(a.duty !== undefined && b.duty !== undefined ? { duty: mix(a.duty, b.duty) } : {}) };
}
