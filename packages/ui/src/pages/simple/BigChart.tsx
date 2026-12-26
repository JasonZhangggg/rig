// The one large chart a part's page is built on: a reading over the last minute, or five, straight on the page. Its scale
// is down the left and never moves with the reading, the time runs along the bottom, and at the right end is what it reads
// beside the limits it's held against. What's under the line is tinted, in every chart alike. Over it, the lowest, average
// and highest of what's drawn. The line runs in from the right at the speed of time (flow.ts); its points are the readings.
// Pointing at it, or the arrow keys, marks that moment and says what it read in a small card beside it, and a press keeps the moment.
import { useContext, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { SensorTrace } from "@rig/core";
import { copy, menuOn, type MenuItem } from "../../components/Menu";
import { useOverDay } from "../../components/sheet/SensorTable";
import { scaleTo, spread, type Span } from "./chartScale";
import { useFlow } from "./flow";
import { SpanCtx, spanWords } from "./pick";

type Points = SensorTrace["points"];
export interface Level { at: number; words: string }
export interface BigChartProps {
  /** Its name, or none for the only one there is. */
  title?: string;
  /** In the title's place: the menu of what else the chart can show. */
  menu?: ReactNode;
  unit: string;
  /** In the unit it's said in. */
  points: Points;
  now: number;
  /** After the figure and its unit: "in use". */
  nowWords?: string;
  say: (v: number) => string;
  /** Lines across, named at the right end. */
  levels?: Level[];
  /** Its scale, from the bottom to the top: 0 to the most it can be, so the height alone says how much that is. From 0 to a round figure over all that's drawn, unless said. */
  scale?: { from: number; to: number; ticks: number[] };
  /** Without one, the least that figure is. */
  least?: number;
  /** When something held it back. */
  held?: { spans: Span[]; words: string };
  /** From a level down to now, and what that is: "lost to power limit". */
  gap?: { to: number; fig: string; words: string };
  /** What else it can draw, for its right click. */
  draw?: MenuItem[];
  /** Its place on Performance, for the same over the day. */
  place?: string;
}

/** Its height on a wide page, which the words at its end are kept apart by. Everything stands at a share of it, so a narrow page can draw it lower. */
const H = 330, LABEL = 20, GAP = 56;
const high = (y: number) => `${((y / H) * 100).toFixed(2)}%`;
const agoWords = (ms: number) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s ago` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ""} ago`; };
const STEP: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: -15, PageDown: 15, Home: -Infinity, End: Infinity };

/** A moment in it: where the pointer stands, whose reading changes as the line runs by, or a reading, which it follows. */
type Moment = { x: number } | { t: number };

export function BigChart({ title: name, menu, unit, points, now, nowWords, say, levels = [], scale, least = 0, held, gap, draw, place }: BigChartProps) {
  const span = useContext(SpanCtx), title = name ?? spanWords(span), plot = useRef<HTMLDivElement>(null), box = useRef<HTMLElement>(null);
  const [picked, setPicked] = useState<Moment | null>(null), [pinned, setPinned] = useState(false), day = useOverDay(place);
  const leave = () => { if (!pinned) setPicked(null); }, unpin = () => { setPinned(false); setPicked(null); };
  const end = points[points.length - 1]?.t ?? 0;
  // A little more than it shows, for the left edge while the newest is still on its way in.
  const drawn = points.filter((p) => p.t >= end - span - 5000), known = drawn.filter((p): p is { t: number; v: number } => p.v !== null), last = known[known.length - 1]?.v ?? now;
  const { from: lo, to: hi, ticks } = scale ?? scaleTo(Math.max(now, least, ...known.map((p) => p.v), ...levels.map((l) => l.at)));
  const x = (t: number) => (1 - (end - t) / span) * 1000, y = (v: number) => (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo || 1)) * H;
  const ahead = useFlow(box, span, known.map((p) => ({ t: p.t, y: y(p.v) / H })));

  const runs: { t: number; v: number }[][] = [[]];
  for (const p of drawn) if (p.v === null) runs.push([]); else runs[runs.length - 1].push({ t: p.t, v: p.v });
  const lines = runs.filter((r) => r.length > 1), path = (r: { t: number; v: number }[]) => r.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join("");

  const places = spread([y(last), ...levels.map((l) => y(l.at))], H, LABEL);
  const seen = known.filter((p) => p.t >= end - span && p.t <= end - ahead() + 500), reading = (m: Moment | null) => {
    const t = m && ("t" in m ? m.t : end - ahead() - (1 - m.x) * span);
    return t === null || !seen.length || ("t" in m! && m.t < end - span) ? null : seen.reduce((best, p) => (Math.abs(p.t - t) < Math.abs(best.t - t) ? p : best));
  }, at = reading(picked);
  // A kept moment that has run off the left edge is let go of.
  const gone = pinned && !at;
  useEffect(() => { if (gone) { setPinned(false); setPicked(null); } }, [gone]);
  const over = (e: { clientX: number }): Moment | null => { const r = plot.current!.getBoundingClientRect(); return r.width ? { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) } : null; };
  const point = (e: PointerEvent) => setPicked(over(e));
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape" && pinned) { e.preventDefault(); unpin(); return; }
    if (e.key === "Enter" && at) { e.preventDefault(); if (pinned) unpin(); else { setPicked({ t: at.t }); setPinned(true); } return; }
    const by = STEP[e.key];
    if (by === undefined || !seen.length || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    const i = at ? seen.indexOf(at) : seen.length - 1, k = Math.max(0, Math.min(seen.length - 1, i + by));
    setPicked({ t: seen[k].t });
  };
  // The figures are the line's own, so they always agree with it.
  const vs = known.filter((p) => p.t >= end - span).map((p) => p.v), stats: [string, number][] = vs.length > 1 ? [["Lowest", Math.min(...vs)], ["Average", vs.reduce((a, b) => a + b, 0) / vs.length], ["Highest", Math.max(...vs)]] : [];
  const fig = (v: number) => `${say(v)}${/^[%°]/.test(unit) ? "" : " "}${unit}`, moment = at ?? { t: end, v: now }, tick = (t: number) => `${Number(t.toFixed(2)).toLocaleString("en-US", { minimumFractionDigits: ticks.every((n) => Number.isInteger(n)) ? 0 : 1, useGrouping: unit !== "MHz" })}${unit === "%" ? "%" : ""}`;
  return (
    <section ref={box} className="sp-chart" aria-label={name ? `${name}, ${spanWords(span).toLowerCase()}` : title} {...menuOn(title, () => [
      draw && { label: "Draw", note: title, more: draw }, day && { label: "See it over the day", run: day }, pinned ? { label: "Let go of this moment", note: "Esc", run: unpin } : at && { label: "Keep this moment", run: () => { setPicked({ t: at.t }); setPinned(true); } },
      "line", at && { label: "Copy this moment", run: () => copy(`${title}: ${fig(at.v)}, ${new Date(at.t).toLocaleTimeString("en-US")}`) }, { label: "Copy the numbers", run: () => copy([`Time\t${title}${unit && `, ${unit}`}`, ...known.map((p) => `${new Date(p.t).toLocaleTimeString("en-US")}\t${say(p.v)}`)].join("\n")) }])}>
      <div className="sp-h">{menu ?? <h2>{title}</h2>}<span>{unit}</span>{stats.length > 0 && <dl className="sp-stats">{stats.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{say(v)}</dd></div>)}</dl>}</div>
      <div className="sp-in">
        <div className="sp-y" aria-hidden="true">{ticks.map((t) => <span key={t} style={{ top: high(y(t)) }}>{tick(t)}</span>)}</div>
        <div ref={plot} className="sp-plot" role="slider" tabIndex={0} aria-label={`${title} at a moment`} aria-valuemin={seen.length ? -Math.round((end - seen[0].t) / 1000) : 0} aria-valuemax={0} aria-valuenow={-Math.round((end - moment.t) / 1000)} aria-valuetext={`${fig(moment.v)}, ${agoWords(end - moment.t)}`}
          onPointerDown={(e) => { if (e.pointerType !== "mouse") point(e); }} onPointerMove={(e) => { if (!pinned && (e.buttons || e.pointerType === "mouse")) point(e); }} onPointerLeave={leave} onBlur={leave} onKeyDown={key}
          onClick={(e) => { const it = pinned ? null : reading(over(e)); if (it) { setPicked({ t: it.t }); setPinned(true); } else unpin(); }}>
          <svg viewBox={`0 0 1000 ${H}`} preserveAspectRatio="none" aria-hidden="true">
            {ticks.map((t) => <path key={t} className={t === lo ? "axis" : "grid"} d={`M0 ${y(t)}H1000`} />)}
          </svg>
          <div className="sp-clip"><div data-flow>
            <svg viewBox={`0 0 1000 ${H}`} preserveAspectRatio="none" aria-hidden="true">
              {lines.map((r) => <path key={`f${r[0].t}`} className="wash" d={`${path(r)}L${x(r[r.length - 1].t).toFixed(1)} ${H}L${x(r[0].t).toFixed(1)} ${H}Z`} />)}
              {lines.map((r) => <path key={`l${r[0].t}`} className="line" d={path(r)} />)}
            </svg>
          </div></div>
          <svg viewBox={`0 0 1000 ${H}`} preserveAspectRatio="none" aria-hidden="true">{levels.map((l) => <path key={l.words} className="level" d={`M0 ${y(l.at)}H1000`} />)}</svg>
          <i className="sp-dot" data-ride style={{ left: "100%", top: high(y(last)) }} />
          {at && (
            <div className="sp-at" data-flow>
              <i className={`sp-cross${pinned ? " is-kept" : ""}`} style={{ left: `${x(at.t) / 10}%` }} /><i className="sp-dot" style={{ left: `${x(at.t) / 10}%`, top: high(y(at.v)) }} />
              <p className="sp-tip" data-side={x(at.t) > 500 ? "left" : undefined} style={{ left: `${x(at.t) / 10}%`, top: `clamp(24px, ${high(y(at.v))}, 100% - 24px)` }}><b>{fig(at.v)}</b> <small>{agoWords(end - at.t)}</small></p>
            </div>
          )}
        </div>
        <div className="sp-ends">
          {gap && <p className={`sp-gap${y(last) - y(gap.to) < GAP ? " is-tight" : ""}`} style={{ top: high(y(gap.to)), height: high(Math.max(0, y(last) - y(gap.to))) }}><span><b>{gap.fig}</b>{gap.words}</span></p>}
          <p className="sp-end is-now" data-ride style={{ top: high(places[0]) }}><b>{say(now)}</b>{/^[%°]/.test(unit) ? "" : " "}{unit}{nowWords && ` ${nowWords}`}</p>
          {levels.map((l, i) => <p key={l.words} className="sp-end" style={{ top: high(places[i + 1]) }}><b>{say(l.at)}</b> {l.words}</p>)}
        </div>
        <div className="sp-x" aria-hidden="true">{[4, 3, 2, 1, 0].map((n) => { const ms = (span / 4) * n; return <span key={n} style={{ left: `${(4 - n) * 25}%` }}>{!n ? "0" : ms % 60_000 ? `${ms / 1000} s` : `${ms / 60_000} min`}</span>; })}</div>
        {held && <div className="sp-held"><div data-flow>{held.spans.filter((s) => s.to > end - span).map((s, i) => { const a = Math.max(0, x(s.from) / 10), b = x(s.to) / 10; return <span key={s.from} style={{ left: `${a}%`, width: `${b - a}%` }}>{i === 0 && <em className={a > 50 ? "is-right" : undefined}>{held.words}</em>}</span>; })}</div></div>}
      </div>
    </section>
  );
}
