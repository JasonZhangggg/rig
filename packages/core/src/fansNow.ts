// Every fan as it spins now, for the Cooling close-up: its speed against its top speed and the header it's on where the
// board names it, and how the fans answer the processor's heat over the last day.
import { fanHeader } from "./boardUsage";
import type { BoardItem } from "./build";
import type { HistoryPoint, Reading } from "./model";

export interface FanNow {
  /** "Fan 1", "CPU fan", "Graphics 1". */
  label: string;
  /** The board header it's on ("CPU_FAN1"), when the board's name for it says. */
  header?: string;
  /** On the graphics card, which runs its own fans. */
  card: boolean;
  rpm: number;
  /** The speed it reached at most, from the sensor, when it reports one. */
  top?: number;
}

const rpmOf = (r: Reading) => Math.max(0, Math.round(r.value ?? 0));

/** The fans in the order a person would count them: the board's fans by number, then the card's. */
export function fansNow(readings: readonly Reading[], headers: readonly BoardItem[] = []): FanNow[] {
  const fans = readings.filter((r) => r.type === "fan" && r.value != null);
  const card = fans.filter((r) => /\bgpu\b/i.test(r.name));
  const out = fans.map((r): FanNow => {
    const onCard = card.includes(r);
    const h = onCard ? undefined : fanHeader(r.name, [...headers]);
    const label = onCard ? (card.length > 1 ? `Graphics ${card.indexOf(r) + 1}` : "Graphics")
      : r.name.replace(/^Fan #?(\d+)$/i, "Fan $1").replace(/^CPU Fan$/i, "CPU fan");
    return { label, ...(h ? { header: h.name } : {}), card: onCard, rpm: rpmOf(r), ...(r.max && r.max > 0 ? { top: Math.round(r.max) } : {}) };
  });
  return [...out.filter((f) => !f.card), ...out.filter((f) => f.card)];
}

export interface FanCurve {
  /** The fastest fan's typical speed at each 5° of processor heat, coolest first. */
  steps: { temp: number; rpm: number }[];
  /** "The fans run near 800 rpm at 45°C and speed up to 1,400 rpm at 75°C." in °C; the page converts it. */
  from: { temp: number; rpm: number };
  to: { temp: number; rpm: number };
  /** The fans barely change with heat: a fixed speed, or a curve that starts late. */
  flat: boolean;
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

/**
 * How the fans answer the processor's heat, from the day's recorded points: the fastest fan's median speed in each 5°
 * band of processor temperature. Needs three bands with a few points each, or there's no curve to speak of.
 */
export function fanCurve(points: readonly HistoryPoint[]): FanCurve | undefined {
  const bands = new Map<number, number[]>();
  for (const p of points) {
    if (p.cpu == null || p.fan == null || p.fan <= 0) continue;
    const k = Math.floor(p.cpu / 5) * 5;
    bands.set(k, [...(bands.get(k) ?? []), p.fan]);
  }
  const steps = [...bands].filter(([, v]) => v.length >= 3).sort(([a], [b]) => a - b).map(([k, v]) => ({ temp: k + 2.5, rpm: Math.round(median(v)) }));
  if (steps.length < 3) return undefined;
  const from = steps[0], to = steps[steps.length - 1];
  return { steps, from, to, flat: to.rpm - from.rpm < Math.max(100, from.rpm * 0.1) };
}
