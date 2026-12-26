// Every fan as it spins now, for the Cooling close-up: its speed and the header it's on where the
// board names it, and how the fans answer the processor's heat over the last day.
import { fanHeader } from "./boardUsage";
import { dutyOf } from "./fanRole";
import type { BoardItem } from "./build";
import type { HistoryPoint, Reading } from "./model";

export interface FanNow {
  /** Its sensor's id. */
  id: string;
  /** "Fan 1", "CPU fan", "Graphics 1". */
  label: string;
  /** The input's own name, as its sensor gives it ("Fan #1"): what pc.cooler.pump names. */
  name: string;
  /** The board header it's on ("CPU_FAN1"), when the board's name for it says. */
  header?: string;
  /** On the graphics card, which runs its own fans. */
  card: boolean;
  rpm: number;
  /** The duty the board or card sets it to, in percent, when a control reading sits beside it. */
  duty?: number;
}

const rpmOf = (r: Reading) => Math.max(0, Math.round(r.value ?? 0));

/** The fans in the order a person would count them: the board's fans by number, then the card's. */
export function fansNow(readings: readonly Reading[], headers: readonly BoardItem[] = []): FanNow[] {
  // An input that has never turned (its highest reading is 0) has no fan on it. A fan that stops at rest has turned.
  const fans = readings.filter((r) => r.type === "fan" && r.value != null && !(r.max != null && r.max <= 0 && r.value <= 0));
  const controls = readings.filter((r) => r.type === "control");
  // The card's fans are filed under it. A name says so only for a fan whose part isn't known to be the board's.
  const card = fans.filter((r) => r.part === "gpu" || (r.part !== "fans" && /\bgpu\b/i.test(r.name)));
  const free = [...headers];
  const out = fans.map((r): FanNow => {
    const onCard = card.includes(r);
    // Each header holds one fan, so a header once taken isn't offered to the next fan that names it.
    const h = onCard ? undefined : fanHeader(r.name, free);
    if (h) free.splice(free.indexOf(h), 1);
    const label = onCard ? (card.length > 1 ? `Graphics ${card.indexOf(r) + 1}` : "Graphics")
      : r.name.replace(/^Fan #?(\d+)$/i, "Fan $1").replace(/^CPU Fan$/i, "CPU fan");
    const duty = dutyOf(r, controls.filter((c) => c.part === r.part));
    return { id: r.id, label, name: r.name, ...(h ? { header: h.name } : {}), card: onCard, rpm: rpmOf(r), ...(duty != null ? { duty } : {}) };
  });
  return [...out.filter((f) => !f.card), ...out.filter((f) => f.card)];
}

export interface FanCurve {
  /** The board's fastest fan's typical speed at each 5° of processor heat, coolest first. */
  steps: { temp: number; rpm: number }[];
  /** The coolest and hottest steps, in °C; the page converts them. */
  from: { temp: number; rpm: number };
  to: { temp: number; rpm: number };
  /** A step between the ends clearly faster than both, when the fan peaks in the middle and slows again. */
  peak?: { temp: number; rpm: number };
  /** The fan barely changes with heat: every step within 100 rpm or a tenth of the slowest. */
  flat: boolean;
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

/**
 * How the board's fans answer the processor's heat, from the day's recorded points: the fastest board fan's median speed in each 5° band of
 * processor temperature. The card's fans are left out, since a game spins them up on its own heat. Needs three bands with a few points each,
 * or there's no curve to speak of.
 */
export function fanCurve(points: readonly HistoryPoint[]): FanCurve | undefined {
  const bands = new Map<number, number[]>();
  for (const p of points) {
    if (p.cpu == null || p.boardFan == null || p.boardFan <= 0) continue;
    const k = Math.floor(p.cpu / 5) * 5;
    bands.set(k, [...(bands.get(k) ?? []), p.boardFan]);
  }
  const steps = [...bands].filter(([, v]) => v.length >= 3).sort(([a], [b]) => a - b).map(([k, v]) => ({ temp: k + 2.5, rpm: Math.round(median(v)) }));
  if (steps.length < 3) return undefined;
  const rpms = steps.map((s) => s.rpm);
  const lo = Math.min(...rpms), hi = Math.max(...rpms);
  const from = steps[0], to = steps[steps.length - 1];
  const clear = Math.max(100, lo * 0.1);
  const top = steps.find((s) => s.rpm === hi)!;
  const peak = top.rpm - Math.max(from.rpm, to.rpm) >= clear ? top : undefined;
  return { steps, from, to, ...(peak ? { peak } : {}), flat: hi - lo < clear };
}
