// The recorder: a part's main readings on one clock, the last five minutes of each under the other, with a line to drag
// through them all at once. Along the top, when something held the part back. It draws what Rig kept while it's open, so
// the website, which gets a reading now and then, has none.
import { Fragment, memo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { mhzDigits, TRACE_MS, type SensorRow, type SensorTrace } from "@rig/core";
import { strain, useSensorWords } from "./SensorTable";

const round = (v: number, unit: string) => (unit === "MHz" ? mhzDigits(v) : Math.round(v).toLocaleString("en-US"));

/** One reading as a line. */
export interface LineLane {
  row: SensorRow;
  /** Its name here, when the sensor's own is longer than it needs to be. */
  name?: string;
  /** The reading the page is about: taller, its figure bigger. */
  big?: boolean;
  /** Where its scale starts. 0 unless said. */
  from?: number;
  /** Where its scale ends at least. */
  to?: number;
  /** Said without decimals. */
  round?: boolean;
  /** Lines to hold it against, named after their figure: "220 W" and "limit". `below`: the words go under the line, so two near each other don't collide. */
  marks?: { at: number; words: string; below?: boolean }[];
  /** What else is said under its figure at that moment. */
  under?: { row: SensorRow; before?: string; after?: string }[];
}
/** Many readings of one kind in %, a thin row each, lit by how high they are: a processor's cores. */
export interface RowsLane { name: string; rows: SensorRow[] }
export type Lane = LineLane | RowsLane;
export interface Recording {
  lanes: Lane[];
  /** The sensor that says in words what holds the part back. */
  held?: SensorRow;
}

type Point = SensorTrace["points"][number];
const secs = (ms: number) => Math.round(ms / 1000);
const agoWords = (ms: number) => { const s = secs(ms); return s < 1 ? "Now" : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} ago`; };
/** A round number at or over `v`, so the scale steps now and then and doesn't creep. */
const roundUp = (v: number) => { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); return Math.ceil(v / (p / 4)) * (p / 4); };
const STEP = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: -15, PageDown: 15, Home: -Infinity, End: Infinity } as const;

/** "None" beside a strip of time says nothing: nothing held it back. */
const calm = (reason: string | undefined) => (reason && /^none$/i.test(reason) ? "No limit" : reason);

export function Recorder({ of }: { of: Recording }) {
  const { traces, say, unit } = useSensorWords();
  const plot = useRef<HTMLDivElement>(null);
  // The moment in hand, by its time, so it stays that moment while new readings come in. Null is now.
  const [held, setHeld] = useState<number | null>(null);
  if (!traces) return null;
  const get = (r: SensorRow) => traces.get(r.reading!.id);
  const lanes = of.lanes.filter((l) => ("rows" in l ? l.rows.some(get) : get(l.row)));
  const first = lanes[0] && ("rows" in lanes[0] ? lanes[0].rows.map(get).find((t) => t) : get(lanes[0].row));
  // Every sensor keeps the same moments, so one line's times are everyone's.
  const times = first?.points.map((p) => p.t) ?? [];
  if (!times.length) return null;

  const end = times[times.length - 1], x = (t: number) => (TRACE_MS - (end - t)) / TRACE_MS;
  const nearest = (t: number) => times.reduce((best, v, i) => (Math.abs(v - t) < Math.abs(times[best] - t) ? i : best), times.length - 1);
  const at = held === null ? times.length - 1 : nearest(held);
  const go = (i: number) => { const k = Math.max(0, Math.min(times.length - 1, i)); setHeld(k === times.length - 1 ? null : times[k]); };
  const value = (r: SensorRow) => get(r)?.points[at]?.v ?? null;
  const words = (r: SensorRow) => { const v = value(r), u = unit(r); return v === null ? "–" : `${say(r, v)}${u === "%" || u.startsWith("°") ? u : ` ${u}`}`; };
  const point = (e: PointerEvent) => { const box = plot.current!.getBoundingClientRect(); if (box.width) go(nearest(end - TRACE_MS + ((e.clientX - box.left) / box.width) * TRACE_MS)); };
  const key = (e: KeyboardEvent) => { const by = STEP[e.key as keyof typeof STEP]; if (by === undefined || e.ctrlKey || e.altKey || e.metaKey) return; e.preventDefault(); go(by === -Infinity ? 0 : by === Infinity ? times.length - 1 : at + by); };

  const when = agoWords(end - times[at]), reason = of.held && calm(traces.words(of.held.reading!.id, value(of.held)));
  const plain = (r: SensorRow, v: number) => { const u = unit(r), n = r.reading!.type === "temperature" && u === "°F" ? v * 1.8 + 32 : v; return `${u === "V" ? Math.round(n * 10) / 10 : round(n, u)}${u.startsWith("°") ? "" : " "}${u}`; };
  const figure = (l: LineLane) => { const v = value(l.row); return l.round && v !== null ? round(v, unit(l.row)) : say(l.row, v); };
  const name = (l: LineLane) => l.name ?? l.row.label;
  const spoken = [when, ...(reason ? [reason] : []), ...lanes.flatMap((l) => ("rows" in l ? [] : [`${name(l)} ${words(l.row)}`]))].join(", ");
  return (
    <section className="rec" aria-label="Last 5 minutes">
      <p className="rec-top"><span>Last 5 minutes</span><b>{when}</b></p>
      <div className={`rec-in${of.held ? "" : " is-free"}`}>
        <div ref={plot} className="rec-plot" role="slider" tabIndex={0} aria-label="Moment" aria-valuemin={-secs(end - times[0])} aria-valuemax={0} aria-valuenow={-secs(end - times[at])} aria-valuetext={spoken}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); point(e); }} onPointerMove={(e) => { if (e.buttons || e.pointerType === "mouse") point(e); }}
          onPointerLeave={(e) => { if (e.pointerType === "mouse") setHeld(null); }} onBlur={() => setHeld(null)} onKeyDown={key}>
          {of.held && <div className="rec-lane is-held"><Held points={get(of.held)?.points} words={(v) => traces.words(of.held!.reading!.id, v)} x={x} /></div>}
          {lanes.map((l, i) => ("rows" in l
            ? <div key={i} className="rec-lane is-rows" style={{ height: l.rows.length * 14 }}>{l.rows.map((r) => <Lit key={r.id} points={get(r)?.points ?? []} x={x} />)}</div>
            : <div key={i} className={`rec-lane${l.big ? " is-big" : ""}`}><Line lane={l} trace={get(l.row)!} x={x} plain={(v) => plain(l.row, v)} /></div>))}
          <i className="rec-head" style={{ transform: `translateX(${(x(times[at]) * 100).toFixed(2)}%)` }} />
        </div>
        <div className="rec-side" aria-hidden="true">
          {of.held && <p className="rec-lane is-held">{reason ?? "–"}</p>}
          {lanes.map((l, i) => ("rows" in l ? <div key={i} className="rec-lane is-rows" style={{ height: l.rows.length * 14 }}><span>{l.name}</span></div> : (
            <div key={i} className={`rec-lane${l.big ? " is-big" : ""}`}>
              <span>{name(l)}</span><b>{figure(l)}<small>{unit(l.row)}</small></b>
              {l.under?.map((u) => <em key={u.row.id}>{u.before}{words(u.row)}{u.after}</em>)}
            </div>
          )))}
        </div>
      </div>
    </section>
  );
}

const H = 100;
/** The stretches with readings, as paths over a box 100 wide. A gap in the readings is a gap in the line. */
function runs(points: readonly Point[], x: (t: number) => number, y: (v: number) => number) {
  const out: [number, number][][] = [[]];
  for (const p of points) if (p.v === null) out.push([]); else out[out.length - 1].push([x(p.t) * 100, y(p.v)]);
  return out.filter((r) => r.length > 1).map((r) => ({ from: r[0][0], to: r[r.length - 1][0], d: r.map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(2)} ${b.toFixed(1)}`).join("") }));
}

function Line({ lane, trace, x, plain }: { lane: LineLane; trace: SensorTrace; x: (t: number) => number; plain: (v: number) => string }) {
  const lo = lane.from ?? 0, hi = lo + roundUp((Math.max(trace.max, lane.to ?? 0, ...(lane.marks ?? []).map((m) => m.at)) - lo) * 1.04);
  const up = (v: number) => Math.max(0, Math.min(1, (v - lo) / (hi - lo))), lines = runs(trace.points, x, (v) => H - up(v) * H);
  return (
    <>
      <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" aria-hidden="true">
        {lines.map((l) => <Fragment key={l.d}><path className="a" d={`${l.d}L${l.to.toFixed(2)} ${H}L${l.from.toFixed(2)} ${H}Z`} /><path d={l.d} /></Fragment>)}
      </svg>
      {lane.marks?.map((m) => <span key={m.words} className={`rec-mark${m.below ? " is-below" : ""}`} style={{ bottom: `${(up(m.at) * 100).toFixed(1)}%` }}><i>{plain(m.at)} {m.words}</i></span>)}
    </>
  );
}

/** One row of a rows lane: four strengths, so 150 readings are four paths. */
const Lit = memo(function Lit({ points, x }: { points: readonly Point[]; x: (t: number) => number }) {
  const by: string[] = ["", "", "", ""];
  points.forEach((p, i) => { if (p.v === null || p.v < 4) return; const from = x(p.t) * 100, to = i + 1 < points.length ? x(points[i + 1].t) * 100 : 100; by[Math.min(3, Math.floor(p.v / 25))] += `M${from.toFixed(2)} 0H${to.toFixed(2)}V1H${from.toFixed(2)}Z`; });
  return <svg viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true">{by.map((d, i) => d && <path key={i} d={d} style={{ opacity: 0.2 + i * 0.26 }} />)}</svg>;
});

/** When something held it back: grey for a limit that's normal in a game, amber for heat. */
function Held({ points = [], words, x }: { points?: readonly Point[]; words: (v: number | null) => string | undefined; x: (t: number) => number }) {
  const by = ["", "", ""];
  for (let i = 0; i < points.length;) {
    const kind = strain(words(points[i].v));
    let j = i + 1;
    while (j < points.length && strain(words(points[j].v)) === kind) j++;
    if (points[i].v !== null) { const from = x(points[i].t) * 100, to = j < points.length ? x(points[j].t) * 100 : 100; by[kind] += `M${from.toFixed(2)} 0H${to.toFixed(2)}V1H${from.toFixed(2)}Z`; }
    i = j;
  }
  return <svg viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true">{by.map((d, i) => d && <path key={i} className={["free", "held", "heat"][i]} d={d} />)}</svg>;
}
