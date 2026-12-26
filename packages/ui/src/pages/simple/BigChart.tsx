// The one large chart a part's page is built on: a reading over the last five minutes, straight on the page. Its
// scale is down the left, minutes along the bottom, and at the right end what it reads now beside the limits it's held
// against. Over it, the lowest, average and highest of what's drawn; pointing at it, or the arrow keys, says what it read then, and a press keeps that moment. Nothing in it moves by itself.
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { TRACE_MS, type SensorTrace } from "@rig/core";
import { copy, menuOn, type MenuItem } from "../../components/Menu";
import { useOverDay } from "../../components/sheet/SensorTable";
import { roundTicks, spread, type Span } from "./chartScale";

type Points = SensorTrace["points"];
export interface Level { at: number; words: string }
export interface BigChartProps {
  title: string;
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
  /** A fixed scale, for a share of a whole. */
  from?: number;
  to?: number;
  /** The figures down the left: about how many, 4 unless said, or these. */
  ticks?: number | number[];
  /** The least the scale covers, so a steady reading's own flicker isn't drawn as mountains. */
  least?: number;
  /** Tints what's under the line: how much of a whole is used. */
  fill?: boolean;
  /** When something held it back. `under`: tints what's between the line and this while it did. */
  held?: { spans: Span[]; words: string; under?: number };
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

export function BigChart({ title, menu, unit, points, now, nowWords, say, levels = [], from, to, ticks: marks = 4, least = 0, fill, held, gap, draw, place }: BigChartProps) {
  const plot = useRef<HTMLDivElement>(null);
  /** The moment pointed at, by its time, so it stays that moment while new readings come in. */
  const [picked, setPicked] = useState<number | null>(null), [pinned, setPinned] = useState(false), day = useOverDay(place);
  const leave = () => { if (!pinned) setPicked(null); }, unpin = () => { setPinned(false); setPicked(null); };
  const known = points.filter((p): p is { t: number; v: number } => p.v !== null), end = points[points.length - 1]?.t ?? 0;
  const all = [now, ...known.map((p) => p.v), ...levels.map((l) => l.at)], top = to ?? Math.max(...all), low = from ?? Math.max(0, Math.min(...all, top - least));
  const pad = to === undefined ? (top - low || Math.abs(top) || 1) * 0.06 : 0, ticks = Array.isArray(marks) ? marks : roundTicks(low, top + pad, marks), lo = ticks[0], hi = Math.max(top + pad, lo + 1e-9);
  const x = (t: number) => (1 - (end - t) / TRACE_MS) * 1000, y = (v: number) => (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * H;

  const runs: { t: number; v: number }[][] = [[]];
  for (const p of points) if (p.v === null) runs.push([]); else runs[runs.length - 1].push({ t: p.t, v: p.v });
  const lines = runs.filter((r) => r.length > 1), path = (r: { t: number; v: number }[]) => r.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join("");
  const under = (r: { t: number; v: number }[], v: number, cap?: boolean) => `M${x(r[0].t).toFixed(1)} ${y(v).toFixed(1)}${r.map((p) => `L${x(p.t).toFixed(1)} ${(cap ? Math.max(y(v), y(p.v)) : y(p.v)).toFixed(1)}`).join("")}L${x(r[r.length - 1].t).toFixed(1)} ${y(v).toFixed(1)}Z`;

  const places = spread([y(now), ...levels.map((l) => y(l.at))], H, LABEL);
  const at = picked === null || !known.length ? null : known.reduce((best, p) => (Math.abs(p.t - picked) < Math.abs(best.t - picked) ? p : best));
  const point = (e: PointerEvent) => { const box = plot.current!.getBoundingClientRect(); if (box.width) setPicked(end - (1 - (e.clientX - box.left) / box.width) * TRACE_MS); };
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape" && pinned) { e.preventDefault(); unpin(); return; }
    if (e.key === "Enter" && at) { e.preventDefault(); if (pinned) unpin(); else setPinned(true); return; }
    const by = STEP[e.key];
    if (by === undefined || !known.length || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    const i = at ? known.indexOf(at) : known.length - 1, k = Math.max(0, Math.min(known.length - 1, i + by));
    setPicked(k === known.length - 1 ? null : known[k].t);
  };
  // The figures are the line's own, so they always agree with it.
  const vs = known.map((p) => p.v), stats: [string, number][] = vs.length > 1 ? [["Lowest", Math.min(...vs)], ["Average", vs.reduce((a, b) => a + b, 0) / vs.length], ["Highest", Math.max(...vs)]] : [];
  const fig = (v: number) => `${say(v)}${/^[%°]/.test(unit) ? "" : " "}${unit}`, moment = at ?? { t: end, v: now };
  return (
    <section className="sp-chart" aria-label={title === "Last 5 minutes" ? title : `${title}, last 5 minutes`} {...menuOn(title, () => [
      draw && { label: "Draw", note: title, more: draw }, day && { label: "See it over the day", run: day }, pinned ? { label: "Let go of this moment", note: "Esc", run: unpin } : at && { label: "Keep this moment", run: () => { setPicked(at.t); setPinned(true); } },
      "line", at && { label: "Copy this moment", run: () => copy(`${title}: ${fig(at.v)}, ${new Date(at.t).toLocaleTimeString("en-US")}`) }, { label: "Copy the numbers", run: () => copy([`Time\t${title}${unit && `, ${unit}`}`, ...known.map((p) => `${new Date(p.t).toLocaleTimeString("en-US")}\t${say(p.v)}`)].join("\n")) }])}>
      <div className="sp-h">{menu ?? <h2>{title}</h2>}<span>{unit}</span>{at ? <output>{fig(at.v)} <small>{agoWords(end - at.t)}</small></output> : stats.length > 0 && <dl className="sp-stats">{stats.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{say(v)}</dd></div>)}</dl>}</div>
      <div className="sp-in">
        <div className="sp-y" aria-hidden="true">{ticks.map((t) => <span key={t} style={{ top: high(y(t)) }}>{Number(t.toFixed(2)).toLocaleString("en-US", { minimumFractionDigits: ticks.every((n) => Number.isInteger(n)) ? 0 : 1, useGrouping: unit !== "MHz" })}</span>)}</div>
        <div ref={plot} className="sp-plot" role="slider" tabIndex={0} aria-label={`${title} at a moment`} aria-valuemin={known.length ? -Math.round((end - known[0].t) / 1000) : 0} aria-valuemax={0} aria-valuenow={-Math.round((end - moment.t) / 1000)} aria-valuetext={`${fig(moment.v)}, ${agoWords(end - moment.t)}`}
          onPointerDown={(e) => { if (e.pointerType !== "mouse") point(e); }} onPointerMove={(e) => { if (!pinned && (e.buttons || e.pointerType === "mouse")) point(e); }} onPointerLeave={leave} onBlur={leave} onKeyDown={key}
          onClick={(e) => { if (pinned) { unpin(); return; } const box = plot.current!.getBoundingClientRect(); if (box.width) { setPicked(end - (1 - (e.clientX - box.left) / box.width) * TRACE_MS); setPinned(true); } }}>
          <svg viewBox={`0 0 1000 ${H}`} preserveAspectRatio="none" aria-hidden="true">
            {held?.under !== undefined && held.spans.flatMap((s) => lines.map((r) => r.filter((p) => p.t >= s.from && p.t <= s.to))).filter((r) => r.length > 1).map((r) => <path key={`w${r[0].t}`} className="wash" d={under(r, held.under!, true)} />)}
            {fill && lines.map((r) => <path key={`f${r[0].t}`} className="wash" d={under(r, lo)} />)}
            {ticks.map((t) => <path key={t} className={t === lo ? "axis" : "grid"} d={`M0 ${y(t)}H1000`} />)}
            {levels.map((l) => <path key={l.words} className="level" d={`M0 ${y(l.at)}H1000`} />)}
            {lines.map((r) => <path key={`l${r[0].t}`} className="line" d={path(r)} />)}
          </svg>
          {at ? <><i className={`sp-cross${pinned ? " is-kept" : ""}`} style={{ left: `${x(at.t) / 10}%` }} /><i className="sp-dot" style={{ left: `${x(at.t) / 10}%`, top: high(y(at.v)) }} /></> : <i className="sp-dot" style={{ left: "100%", top: high(y(now)) }} />}
        </div>
        <div className="sp-ends">
          {gap && <p className={`sp-gap${y(now) - y(gap.to) < GAP ? " is-tight" : ""}`} style={{ top: high(y(gap.to)), height: high(Math.max(0, y(now) - y(gap.to))) }}><span><b>{gap.fig}</b>{gap.words}</span></p>}
          <p className="sp-end is-now" style={{ top: high(places[0]) }}><b>{say(now)}</b>{/^[%°]/.test(unit) ? "" : " "}{unit}{nowWords && ` ${nowWords}`}</p>
          {levels.map((l, i) => <p key={l.words} className="sp-end" style={{ top: high(places[i + 1]) }}><b>{say(l.at)}</b> {l.words}</p>)}
        </div>
        <div className="sp-x" aria-hidden="true">{[5, 4, 3, 2, 1, 0].map((m) => <span key={m} style={{ left: `${(5 - m) * 20}%` }}>{m === 5 ? <>5 min<i> ago</i></> : m ? `${m} min` : "0"}</span>)}</div>
        {held && <div className="sp-held">{held.spans.map((s, i) => { const a = Math.max(0, x(s.from) / 10), b = x(s.to) / 10; return <span key={s.from} style={{ left: `${a}%`, width: `${b - a}%` }}>{i === 0 && <em className={a > 50 ? "is-right" : undefined}>{held.words}</em>}</span>; })}</div>}
      </div>
    </section>
  );
}
