// The numbers behind the one large chart: round figures for its scale, and room for the words at its right end.

/** Round figures from under `lo` to `hi`, about `n` steps of them, so the scale steps now and then and doesn't creep. */
export function roundTicks(lo: number, hi: number, n = 4): number[] {
  const rough = (hi - lo) / n || 1, p = 10 ** Math.floor(Math.log10(rough)), step = ([1, 2, 2.5, 5, 10].find((m) => m * p >= rough * 0.999) ?? 10) * p;
  const from = Math.floor(lo / step + 1e-9), out: number[] = [];
  for (let i = from; i * step <= hi + step * 1e-6; i++) out.push(Number((i * step).toPrecision(12)));
  return out;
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
