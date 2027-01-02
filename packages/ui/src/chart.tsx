// Small SVG charts drawn with theme colors (CSS variables), no chart library.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatTemp, intoIt, toUnit, type HistoryKey, type HistoryPoint, type ReadingUnit } from "@rig/core";
import { useTempUnit } from "./state";
import { dateText } from "./dateText";
import { useScrub, type TipContent } from "./components/Tip";

/** The element's width in CSS pixels, so a chart draws at its real size and its text isn't stretched. */
export function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => { if (el.clientWidth) setW(el.clientWidth); };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const clock = (t: number, seconds = false) => dateText(new Date(t), { hour: "numeric", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}) });

interface LineChartProps {
  points: HistoryPoint[];
  /** Each line: the reading it draws, its color class, and its name in the readout (the part's name by default). */
  series: { key: HistoryKey; cls: string; name?: string }[];
  w?: number; h?: number;
  limit?: { v: number; label: string };
  bands?: boolean;
  /** What the lines measure: temperatures in Celsius (shown in the viewer's unit), percent, or fan speed. */
  unit?: ReadingUnit;
  label?: string;
  /** Moments to point out: a numbered line, or a shaded stretch when it has an end. */
  marks?: { t: number; until?: number; n: number; strong?: boolean }[];
  /** A moment to hold the readout at, until the pointer or keys move it. */
  pin?: number | null;
  /** Escape dismissed the readout, so whatever pinned it can let go. */
  onUnpin?: () => void;
  /** Times count from zero, the start of what's charted, so the axis and the readout say how far in they are. */
  elapsed?: boolean;
  /** One point of the lead line to name on the chart itself, like its highest. */
  spot?: { t: number; v: number };
}

const names: Record<HistoryKey, string> = {
  cpu: "Processor", gpu: "Graphics card", fan: "Fastest fan", cpuLoad: "Processor", gpuLoad: "Graphics card", mem: "Memory", drive: "Drive", board: "Motherboard",
};

/** Each line's grey, by its class, for its key in the card: the same as the line. A part charted alone is classed the lead. */
const ink: Record<string, string> = { cpu: "var(--p-cpu)", gpu: "var(--p-gpu)" };

/** The index of the reading nearest to t, in points sorted by time. */
function nearest(points: readonly HistoryPoint[], t: number) {
  let lo = 0, hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].t <= t) lo = mid; else hi = mid;
  }
  return Math.abs(points[hi].t - t) < Math.abs(points[lo].t - t) ? hi : lo;
}

/**
 * Fewer, calmer points: readings grouped into about one per few pixels, each keeping the highest value of each line,
 * so minute-by-minute jitter doesn't draw as noise but every peak and every crossing of the limit stays.
 */
export function calm(points: readonly HistoryPoint[], keys: readonly HistoryKey[], slots: number): HistoryPoint[] {
  if (points.length <= slots * 1.5) return points as HistoryPoint[];
  const t0 = points[0].t, size = (points[points.length - 1].t - t0) / slots || 1;
  const out: HistoryPoint[] = [];
  let slot = -1, group: HistoryPoint[] = [];
  const flush = () => {
    if (!group.length) return;
    const lead = keys[keys.length - 1];
    const top = group.reduce((a, p) => ((p[lead] ?? -Infinity) > (a[lead] ?? -Infinity) ? p : a), group[0]);
    const merged: HistoryPoint = { ...top, busy: group.some((p) => p.busy), game: group.find((p) => p.game)?.game ?? top.game };
    for (const k of keys) {
      const xs = group.map((p) => p[k]).filter((v): v is number => v != null);
      merged[k] = xs.length ? Math.max(...xs) : null;
    }
    out.push(merged);
  };
  for (const p of points) {
    const s = Math.min(slots - 1, Math.floor((p.t - t0) / size));
    if (s !== slot) { flush(); slot = s; group = []; }
    group.push(p);
  }
  flush();
  return out;
}

/** A message in the chart's place, the same size, so the page doesn't jump when the chart arrives. */
export function ChartNote({ children, busy }: { children: string; busy?: boolean }) {
  return <div className="chart chart-empty" role="status" aria-busy={busy || undefined}><p className={busy ? "loading" : "muted"}>{busy ? <span className="shimmer">{children}</span> : children}</p></div>;
}

/** Temperatures (in the viewer's unit) or load over time, with shaded busy periods. Gaps where the PC was off stay empty. */
export function LineChart(props: LineChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>(props.w ?? 860);
  return (
    <div ref={ref}>
      {props.points.length < 2 ? <ChartNote>Not enough readings yet. Rig logs temperatures every minute while it runs.</ChartNote> : <LineChartSvg {...props} w={width} />}
    </div>
  );
}

const NO_MARKS: NonNullable<LineChartProps["marks"]> = [];

/** A dot on the lead line with its figure over it, or under it with no room above. */
function Spot({ x, y, says, w, top }: { x: number; y: number; says: string; w: number; top: number }) {
  const half = says.length * 3.6, over = y - 10 > top + 4;
  return (
    <g className="chart-spot">
      <circle cx={x} cy={y} r={4} className="chart-dot gpu" />
      <text x={Math.min(Math.max(x, 44 + half), w - 16 - half)} y={over ? y - 11 : y + 21} textAnchor="middle">{says}</text>
    </g>
  );
}

function LineChartSvg({ points: raw, series, w = 860, h = 240, limit, bands, unit: kind = "temp", label = "Temperature history", marks = NO_MARKS, pin = null, onUnpin, elapsed, spot }: LineChartProps) {
  const unit = useTempUnit();
  const percent = kind === "percent", rpm = kind === "rpm";
  // Everything but the readout, worked out once per set of points, so following the pointer stays quick on a month of readings.
  const g = useMemo(() => {
    const cv = (c: number) => (kind === "temp" ? toUnit(c, unit) : c);
    const pad = { l: 40, r: 16, t: 14, b: 28 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const points = calm(raw, series.map((s) => s.key), Math.max(40, Math.round(iw / 4)));
    const t0 = points[0].t, t1 = points[points.length - 1].t;
    const vals = points.flatMap((p) => series.map((s) => p[s.key])).filter((v): v is number => v != null).map(cv);
    const top = vals.length ? Math.max(...vals) : 0;
    const step = percent ? 25 : rpm ? (top > 4000 ? 1000 : 500) : unit === "f" ? 20 : 10;
    const yMin = percent || rpm ? 0 : Math.min(Math.floor(cv(30) / step) * step, Math.floor(Math.min(...vals) / step) * step);
    const yMax = percent ? 104 : rpm ? Math.max(step * 2, Math.ceil(top / step) * step) + step / 10
      : Math.max(limit ? cv(limit.v) + 5 : 0, Math.ceil(top / step) * step + 5);
    const x = (t: number) => pad.l + ((t - t0) / (t1 - t0 || 1)) * iw;
    const y = (v: number) => pad.t + ih - ((v - yMin) / (yMax - yMin)) * ih;
    const gap = ((t1 - t0) / points.length) * 3;

    const bandRects: [number, number][] = [];
    if (bands) {
      let start: number | null = null;
      points.forEach((p, i) => {
        if (p.busy && start === null) start = p.t;
        if ((!p.busy || i === points.length - 1) && start !== null) { bandRects.push([start, p.t]); start = null; }
      });
    }
    // Three gridlines at most, at the first round step that spaces them that far apart.
    const every = [1, 2, 5, 10].map((m) => step * m).find((s) => Math.floor(yMax / s) - Math.ceil(yMin / s) < 3) ?? step * 10;
    const grid: number[] = [];
    for (let v = Math.ceil(yMin / every) * every; v <= yMax; v += every) grid.push(v);
    // Numbers of moments that sit close together step down so each stays readable.
    let lastX = -Infinity, row = 0;
    const labelled = [...marks].filter((m) => m.t >= t0 && m.t <= t1).sort((a, b) => a.t - b.t).map((m) => {
      row = x(m.t) - lastX < 18 ? row + 1 : 0;
      lastX = x(m.t);
      return { ...m, row };
    });
    const span = t1 - t0;
    const day = 864e5;
    const ticks: { t: number; label: string }[] = [];
    if (elapsed) {
      // From zero, in whole steps of which a few fit.
      const every = [5, 10, 15, 30, 60, 120, 240].map((m) => m * 60_000).find((s) => span / s <= 5) ?? 480 * 60_000;
      for (let t = 0; t <= t1; t += every) ticks.push({ t, label: t ? intoIt(t) : "Start" });
    } else if (span <= 2 * 36e5) {
      const every = (span <= 20 * 60_000 ? 5 : span <= 70 * 60_000 ? 10 : 30) * 60_000;
      for (let t = Math.ceil(t0 / every) * every; t <= t1; t += every) ticks.push({ t, label: clock(t) });
    } else if (span <= 8 * 36e5) {
      const first = new Date(t0); first.setMinutes(0, 0, 0);
      if (first.getTime() < t0) first.setHours(first.getHours() + 1);
      for (let t = first.getTime(); t <= t1; t += 36e5) ticks.push({ t, label: dateText(new Date(t), { hour: "numeric" }) });
    } else if (span <= 1.5 * day) {
      for (let t = Math.ceil(t0 / (6 * 36e5)) * 6 * 36e5; t <= t1; t += 6 * 36e5) ticks.push({ t, label: dateText(new Date(t), { hour: "numeric" }) });
    } else {
      const every = span > 10 * day ? 5 : 1;
      const first = new Date(t0); first.setHours(24, 0, 0, 0);
      for (let t = first.getTime(), i = 0; t <= t1; t += day, i++) if (i % every === 0) ticks.push({ t, label: dateText(new Date(t), every === 1 ? { weekday: "short" } : { month: "short", day: "numeric" }) });
    }
    // With no room for every label side by side, as in the panel beside a page, every second or third one stays.
    const ends = (k: { t: number; label: string }) => { const long = k.label.length * 7, left = x(k.t) - (k.t === t0 ? 0 : k.t === t1 ? long : long / 2); return [left, left + long]; };
    const fits = (ks: typeof ticks) => ks.every((k, i) => !i || ends(k)[0] - ends(ks[i - 1])[1] >= 8);
    const keep = [1, 2, 3, 4, 6, 12].find((n) => fits(ticks.filter((_, i) => i % n === 0))) ?? ticks.length;
    if (keep > 1) ticks.splice(0, ticks.length, ...ticks.filter((_, i) => i % keep === 0));
    // A short stretch with few readings may hold no round times, so its start and end are labelled instead.
    if (ticks.length < 2) ticks.splice(0, ticks.length, { t: t0, label: clock(t0, span < 10 * 60_000) }, { t: t1, label: clock(t1, span < 10 * 60_000) });
    const path = (k: HistoryKey) => {
      let d = "", prev: HistoryPoint | null = null;
      for (const p of points) {
        const v = p[k];
        if (v == null) { prev = null; continue; }
        d += `${!prev || p.t - prev.t > gap ? "M" : "L"}${x(p.t).toFixed(1)},${y(cv(v)).toFixed(1)}`;
        prev = p;
      }
      return d;
    };
    // The limit's label sits at the right end, above the line or under it, wherever the lines leave it room.
    let limitAt = { x: w - pad.r - 4, y: 0, start: false };
    if (limit) {
      const ly = y(cv(limit.v)), lw = limit.label.length * 6.5;
      const clear = (left: number, top: number) => !points.some((p) => {
        const px = x(p.t);
        if (px < left - 8 || px > left + lw + 8) return false;
        return series.some((s) => { const v = p[s.key]; if (v == null) return false; const py = y(cv(v)); return py > top - 3 && py < top + 16; });
      });
      const r = w - pad.r - 4, l = pad.l + 4;
      const spots = [{ x: r, y: ly - 6, start: false }, { x: r, y: ly + 15, start: false }, { x: l, y: ly - 6, start: true }, { x: l, y: ly + 15, start: true }];
      limitAt = spots.find((s) => clear(s.start ? s.x : s.x - lw, s.y - 11)) ?? spots[0];
    }
    const layer = (
      <>
        {marks.filter((m) => m.until != null).map((m) => <rect key={`s${m.n}`} x={x(m.t)} y={pad.t} width={Math.max(2, x(m.until!) - x(m.t))} height={ih} className="chart-band chart-span" />)}
        {bandRects.map(([a, b]) => <rect key={a} x={x(a)} y={pad.t} width={Math.max(2, x(b) - x(a))} height={ih} className="chart-band" />)}
        {grid.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} className="chart-grid" />
            <text x={pad.l - 8} y={y(v) + 4} className="chart-tick" textAnchor="end">{rpm ? (v >= 1000 ? `${v / 1000}k` : v) : v}{percent ? "%" : rpm ? "" : "°"}</text>
          </g>
        ))}
        {ticks.map((k) => <text key={k.t} x={x(k.t)} y={h - 8} className="chart-tick" textAnchor={k.t === t0 ? "start" : k.t === t1 ? "end" : "middle"}>{k.label}</text>)}
        {limit && (
          <>
            <line x1={pad.l} x2={w - pad.r} y1={y(cv(limit.v))} y2={y(cv(limit.v))} className="chart-limit" />
            <text x={limitAt.x} y={limitAt.y} className="chart-tick chart-limit-label" textAnchor={limitAt.start ? "start" : "end"}>{limit.label}</text>
          </>
        )}
        {series.map((s) => <path key={s.key} d={path(s.key)} className={`chart-line ${s.cls}`} vectorEffect="non-scaling-stroke" />)}
        {spot && <Spot x={x(spot.t)} y={y(cv(spot.v))} says={percent ? `${Math.round(spot.v)}%` : rpm ? `${Math.round(spot.v).toLocaleString("en-US")} rpm` : formatTemp(spot.v, unit)} w={w} top={pad.t} />}
        {labelled.map((m) => (
          <g key={m.n} className={`chart-mark${m.strong ? " strong" : ""}`}>
            {m.until == null && <line x1={x(m.t)} x2={x(m.t)} y1={pad.t} y2={pad.t + ih} vectorEffect="non-scaling-stroke" />}
            <text x={x(m.t)} y={pad.t + 12 + m.row * 15} textAnchor={m.until == null ? "middle" : "start"} dx={m.until == null ? 0 : 5}>{m.n}</text>
          </g>
        ))}
      </>
    );
    return { points, span, day, pad, ih, x, y, cv, layer };
  }, [raw, series, w, h, limit, bands, kind, unit, marks, percent, rpm, elapsed, spot]);
  const { points, span, day, pad, ih, x, y, cv } = g;

  const fmt = (v: number | null | undefined) => (v == null ? "–" : percent ? `${Math.round(v)}%` : rpm ? `${Math.round(v).toLocaleString("en-US")} rpm` : formatTemp(v, unit));
  const whenText = (t: number) => elapsed ? `${intoIt(t)} in` : span < 10 * 60_000 ? clock(t, true) : span <= 1.5 * day ? clock(t)
    : dateText(new Date(t), span > 10 * day ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } : { weekday: "short", hour: "numeric", minute: "2-digit" });
  const lead = series[series.length - 1].key;
  const reading = (p: HistoryPoint): TipContent => ({
    title: whenText(p.t),
    rows: series.map((s) => ({ name: s.name ?? names[s.key], value: fmt(p[s.key]), color: ink[s.cls] })),
  });
  const scrub = useScrub({
    n: points.length, w, h,
    x: (i) => x(points[i].t),
    y: (i) => { const v = points[i][lead]; return v == null ? null : y(cv(v)); },
    tip: (i) => reading(points[i]),
    rest: pin == null ? null : nearest(points, pin),
    onClear: onUnpin,
    quiet: true,
  });
  const cur = scrub.i == null ? null : points[scrub.i];
  const cx = cur ? x(cur.t) : 0;
  const readout = cur ? `${whenText(cur.t)}: ${series.map((s) => `${s.name ?? names[s.key]} ${fmt(cur[s.key])}`).join(", ")}` : "";
  // In a narrow chart a card held on the pinned moment would cover the line it describes, so that moment is a line of
  // text above the plot instead. Moving the pointer or keys over the chart still brings the card.
  const inline = cur && scrub.resting && w <= 520 ? reading(cur) : null;

  return (
    <div className="chart-box">
      {inline && (
        <p className="chart-pinned" aria-hidden="true">
          <span className="chart-pinned-when">{inline.title}</span>
          {inline.rows!.map((r) => <span key={r.name}><i className="tip-key" style={{ background: r.color }} />{r.name}<b className="num">{r.value}</b></span>)}
        </p>
      )}
      <svg className="chart" viewBox={`0 0 ${w} ${h}`} style={{ height: h }} role="img" aria-label={label} {...scrub.svgProps}>
        {g.layer}
        {cur && (
          <g className="chart-cross" aria-hidden="true">
            <line x1={cx} x2={cx} y1={pad.t} y2={pad.t + ih} vectorEffect="non-scaling-stroke" />
            {series.map((s) => cur[s.key] != null && <circle key={s.key} cx={cx} cy={y(cv(cur[s.key]!))} r={4} className={`chart-dot ${s.cls}`} />)}
          </g>
        )}
      </svg>
      {!inline && scrub.node}
      <p className="sr-only" aria-live="polite">{readout}</p>
    </div>
  );
}
