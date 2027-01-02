// An undervolt on the card's own line of clock against voltage: hold the clock it runs at now with a little less.
import { useMemo } from "react";
import { mhzDigits, voltsAt, type VoltsAt, type VoltsTool as Tool } from "@rig/core";
import { useWidth } from "../drives/useWidth";
import { byKeys, Choice, useDrag, type Fig } from "./draw";

const H = 268, PAD = { left: 48, right: 12, top: 22, bottom: 26 };
const round = (n: number, by: number, up: boolean) => (up ? Math.ceil(n / by) : Math.floor(n / by)) * by;
export function VoltsTool({ tool, at, onMove }: { tool: Tool; at: VoltsAt; onMove: (at: VoltsAt) => void }) {
  const { ref, px } = useWidth<HTMLDivElement>(), w = px || 640;
  const seen = useMemo(() => { const all = tool.steps.reduce((n, s) => n + s.ms, 0); return tool.steps.filter((s) => s.ms > all * 0.005); }, [tool]);
  const mv = [...seen.map((s) => s.mv), ...tool.stops, tool.mv], mhz = [...seen.map((s) => s.mhz), tool.mhz];
  const v0 = round(Math.min(...mv) - 10, 25, false), v1 = round(Math.max(...mv) + 10, 25, true), f0 = round(Math.min(...mhz) - 10, 50, false), f1 = round(Math.max(...mhz) + 10, 50, true);
  const x = (v: number) => PAD.left + ((v - v0) / (v1 - v0)) * (w - PAD.left - PAD.right), y = (f: number) => H - PAD.bottom - ((f - f0) / (f1 - f0)) * (H - PAD.top - PAD.bottom);
  const most = Math.max(...seen.map((s) => s.ms)), to = (v: number) => { const next = voltsAt(tool, v); if (next.to !== at.to) onMove(next); };
  const drag = useDrag(() => [x(at.to), y(tool.mhz)], (px) => to(v0 + ((px - PAD.left) / (w - PAD.left - PAD.right)) * (v1 - v0)));
  const under = seen.filter((s) => s.mv < at.to), stops = [...tool.stops].sort((a, b) => a - b), by = Math.max(25, round((v1 - v0) / (w < 480 ? 4 : 7), 25, true)), rows = Math.max(50, round((f1 - f0) / 5, 50, true));
  return (
    <>
      <div className="tu-top"><Choice label="Voltage" says="Volts" picks={tool.stops.map((v, i) => ({ id: v, text: `${v} ${i ? "next" : "first"}` }))} at={at.to} onPick={to} /></div>
      <div ref={ref} className="tu-draw" style={{ height: H }}>
        <svg viewBox={`0 0 ${w} ${H}`} width={w} height={H} role="group" aria-label="The card's clock at each voltage">
          {Array.from({ length: Math.floor((f1 - f0) / rows) + 1 }, (_, i) => f0 + i * rows).map((f) => <g key={f}><line className="tu-grid" x1={PAD.left} x2={w - PAD.right} y1={y(f)} y2={y(f)} /><text x={PAD.left - 8} y={y(f) + 4} textAnchor="end">{mhzDigits(f)}</text></g>)}
          {Array.from({ length: Math.floor((v1 - v0) / by) + 1 }, (_, i) => v0 + i * by).map((v) => <text key={v} x={x(v)} y={H - 6} textAnchor={v === v0 ? "start" : v === v1 ? "end" : "middle"}>{v}{v === v0 ? " mV" : ""}</text>)}
          <path className="tu-now" d={seen.map((s, i) => `${i ? "L" : "M"}${x(s.mv)} ${y(s.mhz)}`).join("")} />
          {seen.map((s) => <circle key={s.mv} className="tu-spent" cx={x(s.mv)} cy={y(s.mhz)} r={(3 + 7 * Math.sqrt(s.ms / most)).toFixed(1)} />)}
          <path className="tu-try" d={[...under.map((s) => `${x(s.mv)} ${y(s.mhz)}`), `${x(at.to)} ${y(tool.mhz)}`, `${x(v1)} ${y(tool.mhz)}`].map((p, i) => `${i ? "L" : "M"}${p}`).join("")} />
          <text className="tu-ink" x={x(tool.mv) + 12} y={y(tool.mhz) + 24}>Usual</text>
          <g className="tu-point" tabIndex={0} role="slider" aria-label="Voltage to hold the clock at" aria-valuemin={stops[0]} aria-valuemax={stops[stops.length - 1]} aria-valuenow={at.to} aria-valuetext={`${mhzDigits(tool.mhz)} megahertz at ${at.to} millivolts`} transform={`translate(${x(at.to).toFixed(1)} ${y(tool.mhz).toFixed(1)})`}
            {...drag} onKeyDown={(e) => byKeys(e, { step: (dx, dy) => to(at.to + Math.sign(dx || dy) * 25), home: () => to(tool.stops[0]) })}>
            <circle className="tu-hit" r="24" /><circle className="tu-knob" r="8" /><text x={x(at.to) < 190 ? -4 : 0} y="-14" textAnchor={x(at.to) < 190 ? "start" : "end"}>{mhzDigits(tool.mhz)} MHz at {at.to} mV</text>
          </g>
        </svg>
      </div>
    </>
  );
}
export const voltsFigs = (tool: Tool, at: VoltsAt): Fig[] => [{ name: "Clock", value: mhzDigits(tool.mhz), unit: "MHz", note: "same as now" }, { name: "Voltage", value: `−${tool.mv - at.to}`, unit: "mV", note: `was ${tool.mv}` }];
