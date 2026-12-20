// A load test's readings over its length: temperature against each part's limit, the clock it kept, and the power it
// drew, one small chart each, stacked on the same time line. The processor is the quiet grey and the graphics card the
// chart's blue, as everywhere in Rig. The moment a part reached its limit and slowed is marked across all three.
import { useId, useMemo, useState, type PointerEvent } from "react";
import { clockText, secondsText, type LoadSample } from "@rig/core";
import { useWidth } from "../logs/Lanes";
import { useTemp } from "../../state";

type Key = keyof Omit<LoadSample, "s">;
interface Series { part: "cpu" | "gpu"; key: Key; name: string }
interface Lane { title: string; unit: "temp" | "clock" | "power"; series: Series[]; /** Each series on its own scale: the clocks, whose units and sizes differ. */ own?: boolean }

/** Each part's class, written out so the stylesheet check finds them. */
export const PART_CLASS = { cpu: "is-cpu", gpu: "is-gpu" } as const;

const H = 84, GAP = 26, LEFT = 0, RIGHT = 96;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export interface ChartMark { part: "cpu" | "gpu"; s: number; label: string }

export function TestChart({ samples, total, parts, limits, marks = [], label }: {
  samples: readonly LoadSample[];
  /** The test's whole length, seconds: the time line runs to it, so a running test's lines grow across. */
  total: number;
  parts: ("cpu" | "gpu")[];
  limits: { cpu?: number; gpu?: number };
  marks?: ChartMark[];
  label: string;
}) {
  const temp = useTemp();
  const [ref, w] = useWidth<HTMLDivElement>(640);
  const [at, setAt] = useState<number | null>(null);
  const clip = useId();
  const lanes = useMemo<Lane[]>(() => {
    const has = (k: Key) => samples.some((x) => typeof x[k] === "number");
    const pick = (keys: [("cpu" | "gpu"), Key, string][]) => keys.filter(([p, k]) => parts.includes(p) && has(k)).map(([part, key, name]) => ({ part, key, name }));
    return [
      { title: "Temperature", unit: "temp" as const, series: pick([["cpu", "cpuTemp", "Processor"], ["gpu", "gpuTemp", "Graphics card"]]) },
      { title: "Clock", unit: "clock" as const, own: true, series: pick([["cpu", "cpuClock", "Processor"], ["gpu", "gpuClock", "Graphics card"]]) },
      { title: "Power", unit: "power" as const, series: pick([["cpu", "cpuPower", "Processor"], ["gpu", "gpuPower", "Graphics card"]]) },
    ].filter((l) => l.series.length);
  }, [samples, parts]);
  const plotW = Math.max(120, w - LEFT - RIGHT);
  const x = (s: number) => LEFT + (Math.min(s, total) / Math.max(1, total)) * plotW;
  const height = lanes.length * (H + GAP);
  const fmt = (unit: Lane["unit"], part: "cpu" | "gpu", v: number) => (unit === "temp" ? temp(v) : unit === "power" ? `${Math.round(v)} W` : clockText(v, part));
  const ticks = Array.from({ length: Math.floor(total / 60) + 1 }, (_, i) => i * 60).filter((s) => s <= total);
  if (total <= 90) ticks.splice(0, ticks.length, ...[0, 30, 60, 90].filter((s) => s <= total));
  const near = at == null ? null : samples.reduce<LoadSample | null>((b, s) => (!b || Math.abs(s.s - at) < Math.abs(b.s - at) ? s : b), null);
  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const s = ((e.clientX - r.left - LEFT) / plotW) * total;
    setAt(s >= 0 && s <= total && samples.length ? s : null);
  };

  return (
    <div className="tc" ref={ref}>
      <div className="tc-key" aria-hidden="true">
        {parts.includes("cpu") && <span className="tc-key-cpu"><i />Processor</span>}
        {parts.includes("gpu") && <span className="tc-key-gpu"><i />Graphics card</span>}
      </div>
      <svg className="tc-svg" width={w} height={height + 18} role="img" aria-label={label} onPointerMove={onMove} onPointerLeave={() => setAt(null)}>
        <defs><clipPath id={clip}><rect x={LEFT} y={0} width={plotW} height={height} /></clipPath></defs>
        {lanes.map((lane, li) => {
          const top = li * (H + GAP) + 16;
          const vals = lane.series.flatMap((s) => samples.map((x) => x[s.key]).filter((v): v is number => typeof v === "number"));
          const lim = lane.unit === "temp" ? lane.series.map((s) => limits[s.part]).filter((v): v is number => !!v) : [];
          // A scale of its own spans at least 15% of the reading, so a clock that held within a few MHz draws
          // flat instead of filling the lane with its noise.
          const range = (vs: number[], zero: boolean, own = false): [number, number] => {
            let lo = zero ? 0 : Math.min(...vs), hi = Math.max(...vs);
            const least = own ? Math.abs(hi) * 0.15 : 0;
            if (hi - lo < least) { const mid = (hi + lo) / 2; lo = mid - least / 2; hi = mid + least / 2; }
            const pad = Math.max(1, (hi - lo) * 0.12);
            return [zero ? 0 : lo - pad, hi + pad];
          };
          const shared = range([...vals, ...lim], lane.unit === "power");
          return (
            <g key={lane.title} className="tc-lane">
              <text className="tc-title" x={LEFT} y={top - 6}>{lane.title}</text>
              <line className="tc-base" x1={LEFT} x2={LEFT + plotW} y1={top + H} y2={top + H} />
              {lane.unit === "temp" && limitLines(lane.series, limits, (l) => top + H - ((l - shared[0]) / (shared[1] - shared[0])) * H, temp).map((m) => (
                <g key={`lim-${m.part}`} className={`tc-limit ${PART_CLASS[m.part]}`}>
                  <line x1={LEFT} x2={LEFT + plotW} y1={m.y} y2={m.y} />
                  {m.text && <text x={LEFT + 4} y={m.y - 5}>{m.text}</text>}
                </g>
              ))}
              <g clipPath={`url(#${clip})`}>
                {lane.series.map((s) => {
                  const pts = samples.filter((p) => typeof p[s.key] === "number");
                  if (pts.length < 2) return null;
                  const [lo, hi] = lane.own ? range(pts.map((p) => p[s.key] as number), false, true) : shared;
                  const y = (v: number) => top + H - ((v - lo) / (hi - lo)) * H;
                  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(p.s).toFixed(1)},${y(p[s.key] as number).toFixed(1)}`).join("");
                  return <path key={s.key} className={`tc-line ${PART_CLASS[s.part]}`} d={d} />;
                })}
              </g>
              {lane.series.map((s, k) => {
                const last = [...samples].reverse().find((p) => typeof p[s.key] === "number");
                if (!last) return null;
                return <text key={`v-${s.key}`} className={`tc-end ${PART_CLASS[s.part]}`} x={LEFT + plotW + 6} y={top + 14 + k * 16}>{fmt(lane.unit, s.part, last[s.key] as number)}</text>;
              })}
            </g>
          );
        })}
        {marks.map((m) => (
          <g key={`${m.part}-${m.s}`} className={`tc-mark ${PART_CLASS[m.part]}`}>
            <line x1={x(m.s)} x2={x(m.s)} y1={8} y2={height} />
            <text x={x(m.s) + 5} y={height - 4}>{m.label}</text>
          </g>
        ))}
        {ticks.map((s) => <text key={s} className="tc-tick" x={x(s)} y={height + 14} textAnchor={s === 0 ? "start" : "middle"}>{mmss(s)}</text>)}
        {near && <line className="tc-cursor" x1={x(near.s)} x2={x(near.s)} y1={8} y2={height} />}
      </svg>
      {near && (
        <div className="tc-tip" style={{ left: Math.min(x(near.s) + 10, Math.max(0, w - 190)) }} aria-hidden="true">
          <b>{secondsText(near.s)}</b>
          {lanes.flatMap((l) => l.series.map((s) => typeof near[s.key] === "number" ? <span key={s.key} className={PART_CLASS[s.part]}>{s.name} {l.title.toLowerCase()} <b>{fmt(l.unit, s.part, near[s.key] as number)}</b></span> : null))}
        </div>
      )}
    </div>
  );
}

/**
 * Each part's temperature limit as a dashed line, named at its left end where the lines start low, clear of the
 * readings named on the right. Two limits close together share one name, so the words never sit on each other.
 */
function limitLines(series: Series[], limits: { cpu?: number; gpu?: number }, yOf: (l: number) => number, temp: (v: number) => string): { part: "cpu" | "gpu"; y: number; text?: string }[] {
  const lines = series.flatMap((s) => (limits[s.part] ? [{ part: s.part, l: limits[s.part]!, y: yOf(limits[s.part]!), name: s.name }] : [])).sort((a, b) => a.y - b.y);
  if (lines.length === 1) return [{ part: lines[0].part, y: lines[0].y, text: `limit ${temp(lines[0].l)}` }];
  if (lines.length === 2 && lines[1].y - lines[0].y < 14) {
    const words = lines[0].l === lines[1].l ? `Limit ${temp(lines[0].l)}, both` : `Limits: ${lines.map((x) => `${x.name.toLowerCase()} ${temp(x.l)}`).join(", ")}`;
    return [{ part: lines[0].part, y: lines[0].y, text: words }, { part: lines[1].part, y: lines[1].y }];
  }
  return lines.map((x) => ({ part: x.part, y: x.y, text: `${x.name} limit ${temp(x.l)}` }));
}
