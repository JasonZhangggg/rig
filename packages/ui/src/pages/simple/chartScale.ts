// The numbers behind the one large chart: round figures for its scale, and room for the words at its right end.

const NICE = [1, 2, 2.5, 5, 10];
const round = (rough: number) => { const p = 10 ** Math.floor(Math.log10(rough || 1)); return (NICE.find((m) => m * p >= rough * 0.999) ?? 10) * p; };
const between = (from: number, to: number, step: number) => { const out: number[] = []; for (let i = Math.round(from / step); i <= Math.round(to / step); i++) out.push(Number((i * step).toPrecision(12))); return { from: out[0], to: out[out.length - 1], ticks: out }; };

/** A scale from 0 to a round figure at or over `most`, with a round figure at each line. It changes only when `most` passes its top. */
export function scaleTo(most: number) { const step = round((most > 0 ? most : 1) / 5); return between(0, Math.max(1, Math.ceil(most / step - 1e-6)) * step, step); }
/** For what never comes near 0, like a voltage: round figures around where it has been, at least a tenth of itself apart. */
export function scaleAround(low: number, high: number) {
  const mid = (low + high) / 2, half = Math.max(high - low, Math.abs(mid) * 0.1, 0.01) / 2, step = round(half / 1.5);
  return between(Math.floor((mid - half) / step + 1e-6) * step, Math.ceil((mid + half) / step - 1e-6) * step, step);
}

/** Where words `gap` apart at least go, each as near its own place as that allows, inside 0 to `h`. */
export function spread(at: readonly number[], h: number, gap: number): number[] {
  const order = at.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  for (let n = 1; n < order.length; n++) order[n].y = Math.max(order[n].y, order[n - 1].y + gap);
  // What ran past the bottom goes back up, pushing the ones over it.
  for (let n = order.length - 1, most = h; n >= 0; n--) { order[n].y = Math.min(order[n].y, most); most = order[n].y - gap; }
  const out: number[] = [];
  for (const o of order) out[o.i] = o.y;
  return out;
}

export interface Span { from: number; to: number }
/** Stretches of time (ms) where something held, told by `held` for each reading by its place. A blip under `least` isn't one, and neither is a gap that short. */
export function spansOf(points: readonly { t: number; v: number | null }[], held: (i: number) => boolean, least = 8000): Span[] {
  const out: Span[] = [];
  for (const [i, p] of points.entries()) {
    if (p.v === null || !held(i)) continue;
    const last = out[out.length - 1];
    if (last && p.t - last.to <= least) last.to = p.t; else out.push({ from: p.t, to: p.t });
  }
  return out.filter((s) => s.to - s.from >= least);
}
