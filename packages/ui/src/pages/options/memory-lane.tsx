// The last five minutes of one or two sensors on one clock, for the looks that lead with a chart. A gap in the readings is a gap in the line.
import type { CSSProperties } from "react";
import { TRACE_MS, type SensorTrace } from "@rig/core";

export interface LaneLine { trace: SensorTrace | undefined; /** Drawn from the top down, as writes are under reads. */ down?: boolean; blue?: boolean }

const H = 100;
const steps = (most: number) => { const p = 10 ** Math.floor(Math.log10(most || 1)); return [1, 2, 2.5, 5, 10].map((n) => n * p).find((n) => n >= most) ?? most; };
/** The round number a lane goes up to, so a reading that moves a little doesn't rescale it. */
export const topOf = (least: number, ...traces: (SensorTrace | undefined)[]) => steps(Math.max(least, ...traces.flatMap((t) => t?.points.map((p) => p.v ?? 0) ?? [])));

export function LanePlot({ lines, top, from = 0, h, limit, marks = [] }: { lines: LaneLine[]; /** What the lane's top is, and its foot. */ top: number; from?: number; h: number; limit?: { at: number; text: string }; /** Quiet lines across it, each with its figure. */ marks?: { at: number; text: string }[] }) {
  const y = (v: number) => H - (Math.min(top, Math.max(from, v)) - from) / (top - from) * H;
  const draw = ({ trace, down }: LaneLine) => {
    const points = trace?.points ?? [], end = points[points.length - 1]?.t ?? 0, runs: string[][] = [[]];
    const at = (t: number) => ((TRACE_MS - (end - t)) / TRACE_MS) * 100;
    for (const p of points) if (p.v === null) runs.push([]); else runs[runs.length - 1].push(`${at(p.t).toFixed(2)} ${(down ? H - y(p.v) : y(p.v)).toFixed(2)}`);
    return runs.filter((r) => r.length > 1).map((r) => ({ line: `M${r.join("L")}`, area: `M${r[0].split(" ")[0]} ${down ? 0 : H}L${r.join("L")}L${r[r.length - 1].split(" ")[0]} ${down ? 0 : H}Z` }));
  };
  return (
    <div className="olane" style={{ height: h }}>
      <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" aria-hidden="true">
        {lines.map((l, i) => <g key={i} className={l.blue ? "is-blue" : undefined}>{draw(l).map((d, k) => <g key={k}><path className="a" d={d.area} /><path d={d.line} /></g>)}</g>)}
      </svg>
      {marks.map((m) => <i key={m.text} style={{ top: `${y(m.at)}%` } as CSSProperties}><span>{m.text}</span></i>)}
      {limit && <i className="is-limit" style={{ top: `${y(limit.at)}%` }}><span>{limit.text}</span></i>}
    </div>
  );
}

export const LaneClock = () => <p className="olane-clock">{["5 min ago", "4", "3", "2", "1", "Now"].map((t, i) => <span key={t} style={{ left: `${i * 20}%` }}>{t}</span>)}</p>;
