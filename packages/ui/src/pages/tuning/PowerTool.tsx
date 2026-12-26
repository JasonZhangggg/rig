// The card's power limit: one handle over the watts its games really drew, under the speed someone else kept at each limit.
import { heldShare, keptAt, POWER_STEP, powerAt, powerShare, signed, type PowerAt, type PowerTool as Tool } from "@rig/core";
import { useWidth } from "../drives/useWidth";
import { byKeys, count, plus, useDrag, type Fig } from "./draw";

const H = 236, LEFT = 10, RIGHT = 10, TRACK = 188, BARS = 58;
export function PowerTool({ tool, at, onMove }: { tool: Tool; at: PowerAt; onMove: (at: PowerAt) => void }) {
  const { ref, px } = useWidth<HTMLDivElement>(), w = px || 640, room = w - LEFT - RIGHT, step = tool.unit === "W" ? POWER_STEP : 1;
  const x = (v: number) => LEFT + ((v - tool.min) / (tool.max - tool.min)) * room, to = (v: number) => { const next = powerAt(tool, v); if (next.to !== at.to) onMove(next); };
  const drag = useDrag(() => [x(at.to), 0], (px) => to(tool.min + ((px - LEFT) / room) * (tool.max - tool.min)));
  const say = (v: number) => (tool.unit === "W" ? `${v} W` : signed(v)), kept = tool.kept?.points.map(([share, speed]) => ({ at: (share / 100) * tool.usual, speed })).filter((k) => k.at >= tool.min && k.at <= tool.max) ?? [];
  const worst = Math.min(...kept.map((k) => k.speed), 90), y = (speed: number) => 74 - ((speed - worst) / (100 - worst || 1)) * 48;
  const most = Math.max(1, ...(tool.seen?.counts ?? [])), bar = (room / (tool.max - tool.min)) * POWER_STEP, top = kept.length > 1 ? 0 : 84, narrow = w < 560;
  const tall = H - top;
  return (
    <div ref={ref} className="tu-draw" style={{ height: tall }}>
      <svg viewBox={`0 ${top} ${w} ${tall}`} width={w} height={tall} role="group" aria-label="Power limit">
        {kept.length > 1 && <>
          <text className="tu-ink" y="12">Speed kept, {tool.kept!.of}</text>
          <path className="tu-kept" d={kept.map((k, i) => `${i ? "L" : "M"}${x(k.at)} ${y(k.speed)}`).join("")} />
          {kept.map((k, i) => <g key={k.at}><circle className="tu-kept-dot" cx={x(k.at)} cy={y(k.speed)} r="4" />{(i === kept.length - 1 || x(kept[i + 1].at) - x(k.at) > 50) && <text x={x(k.at) + (i ? -8 : 10)} y={y(k.speed) + (i ? 18 : 14)} textAnchor={i ? "end" : "start"}>{k.speed}%</text>}</g>)}
        </>}
        {tool.seen && <>
          <text className="tu-ink" y="118">Watts in games</text>
          <g className="tu-bars">{tool.seen.counts.map((c, i) => { const from = tool.seen!.from + i * POWER_STEP, h = Math.max(1.5, (c / most) * BARS); return c ? <rect key={from} className={from >= at.to ? "is-cut" : undefined} x={x(from) + 1} width={Math.max(1, bar - 2)} y={TRACK - h} height={h} /> : null; })}</g>
        </>}
        <rect className="tu-track" x={LEFT} y={TRACK} width={room} height="8" rx="4" />
        <text x="0" y="222">{say(tool.min)}</text>
        <text x={w} y="222" textAnchor="end">{say(tool.max)}{narrow ? "" : " most"}</text>
        <line className="tu-nowmark" x1={x(tool.now)} x2={x(tool.now)} y1={TRACK - 4} y2={TRACK + 16} />
        {Math.abs(x(tool.now) - x(at.to)) > 44 && x(tool.now) > 60 && <text className="tu-ink" x={x(tool.now) - (x(tool.now) > w - 110 ? 12 : 0)} y="222" textAnchor="middle">{narrow ? "Current" : `Current, ${say(tool.now)}`}</text>}
        <g className="tu-limit" tabIndex={0} role="slider" aria-label="Power limit" aria-valuemin={tool.min} aria-valuemax={tool.max} aria-valuenow={at.to} aria-valuetext={`${say(at.to)}${tool.unit === "W" ? `, ${powerShare(tool, at.to)}%` : ""}`} transform={`translate(${x(at.to).toFixed(1)} 0)`}
          {...drag} onKeyDown={(e) => byKeys(e, { step: (dx, dy) => to(at.to + (dx || dy) * step), home: () => to(tool.start) })}>
          <line y1={kept.length > 1 ? 22 : 100} y2={TRACK} /><rect className="tu-hit" x="-24" y={top + 20} width="48" height={200 - top} /><circle className="tu-knob" cy={TRACK + 4} r="10" />
          {x(at.to) > 44 && x(at.to) < w - 64 && <text className="tu-hi" y="222" textAnchor="middle">{say(at.to)}</text>}
        </g>
      </svg>
    </div>
  );
}

export function powerFigs(tool: Tool, at: PowerAt): Fig[] {
  if (tool.unit === "%") return [{ name: "Power limit", value: signed(at.to), note: `was ${signed(tool.now)}` }];
  const less = at.to - tool.now, kept = keptAt(tool, at.to), over = heldShare(tool, at.to);
  return [
    { name: "Heat", ...(less ? { value: plus(less), unit: "W" } : { value: "Same" }), note: "at the most" },
    ...(tool.kept ? [{ name: "Speed kept", ...(kept ? { value: kept.replace("%", ""), unit: "%" } : { value: "?" }), note: kept ? tool.kept.of : "Nobody measured it" }] : []),
    ...(over === undefined ? [] : [{ name: "Holds it back", value: count(over), unit: "%", note: "of game time" }]),
  ];
}
