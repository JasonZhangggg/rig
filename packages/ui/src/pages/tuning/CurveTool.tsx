// A fan's curve over the dots this PC's own log has of it: ink is what the fan does now, blue is what's being tried. A dot
// says where it is this second.
import { useMemo, useState } from "react";
import { dutyOn, movePoint, nowLine, quieterBy, rpmFor, startOf, wishAt, type CurveAt, type CurvePoint, type CurveTool as Tool, type FollowTool as Follow, type Heat, type NonEmpty, type Wish } from "@rig/core";
import { useAppSelector } from "../../state";
import { useWidth } from "../drives/useWidth";
import { byKeys, Choice, count, plus, useDrag, type Fig } from "./draw";

const H = 262, X0 = 25, X1 = 95, PAD = { left: 40, right: 12, top: 14, bottom: 26 };
const HEATS = [30, 40, 50, 60, 70, 80, 90], DUTIES = [0, 25, 50, 75, 100];
const scale = (w: number) => ({
  x: (t: number) => PAD.left + ((Math.max(X0, Math.min(X1, t)) - X0) / (X1 - X0)) * (w - PAD.left - PAD.right),
  y: (d: number) => H - PAD.bottom - (d / 100) * (H - PAD.top - PAD.bottom),
  temp: (x: number) => X0 + ((x - PAD.left) / (w - PAD.left - PAD.right)) * (X1 - X0),
  duty: (y: number) => ((H - PAD.bottom - y) / (H - PAD.top - PAD.bottom)) * 100,
});
type Scale = ReturnType<typeof scale>;
const path = (s: Scale, p: readonly CurvePoint[]) => p.map((q, i) => `${i ? "L" : "M"}${s.x(q.temp).toFixed(1)} ${s.y(q.duty).toFixed(1)}`).join("");
const dotsOf = (s: Scale, dots: readonly (readonly number[])[]) => dots.map(([t, d]) => `M${s.x(t).toFixed(1)} ${s.y(d).toFixed(1)}h.01`).join("");

function Grid({ s, w }: { s: Scale; w: number }) {
  return (
    <>
      {DUTIES.map((d) => <g key={d}><line className="tu-grid" x1={PAD.left} x2={w - PAD.right} y1={s.y(d)} y2={s.y(d)} /><text x={PAD.left - 8} y={s.y(d) + 4} textAnchor="end">{d}{d === 100 ? "%" : ""}</text></g>)}
      {HEATS.map((t) => <text key={t} x={s.x(t)} y={H - 6} textAnchor="middle">{t}{t === 30 ? "°C" : ""}</text>)}
    </>
  );
}

/** Where a fan is now: its part's heat, and what it's set to. */
function useFanNow(heat: Heat, card: boolean, name: string): { temp: number; duty: number } | null {
  return useAppSelector((c) => {
    const temp = c.pc.parts?.[heat]?.temp, duty = c.pc.readings?.find((r) => r.type === "control" && r.part === (card ? "gpu" : "fans") && r.name.replace("#", "") === name)?.value;
    return c.pc.online && temp !== undefined && duty != null ? { temp, duty } : null;
  });
}

const WISHES: { id: Wish; text: string }[] = [{ id: "quieter", text: "Quieter" }, { id: "same", text: "Same" }, { id: "cooler", text: "Cooler" }];
export function CurveTool({ tool, at, onMove }: { tool: Tool; at: CurveAt; onMove: (at: CurveAt) => void }) {
  const { ref, px } = useWidth<HTMLDivElement>(), [fan, setFan] = useState(0);
  const w = px || 640, s = useMemo(() => scale(w), [w]), dots = tool.fans[Math.min(fan, tool.fans.length - 1)].dots;
  const seen = useMemo(() => dotsOf(s, dots), [s, dots]), line = useMemo(() => nowLine(dots), [dots]), live = useFanNow(tool.heat, tool.card, tool.fans[fan].name);
  const p = at.points, last = p.length - 1, set = (points: NonEmpty<CurvePoint>) => { if (points !== p) onMove({ kind: "curve", points }); };
  const [low, high] = tool.games, part = tool.heat === "gpu" ? "card" : "processor";
  return (
    <>
      <div className="tu-top">
        {tool.fans.length > 1 && <Choice label="Which fan's dots" says="Seen on" picks={tool.fans.map((f, i) => ({ id: i, text: f.name.replace(/^Fan /, "#") }))} at={fan} onPick={setFan} />}
        <Choice label="Quieter or cooler" picks={WISHES.map((x) => (x.id === "quieter" && tool.notQuieter ? { ...x, off: tool.notQuieter } : x))} at={wishAt(tool, at)} onPick={(x) => set(tool.curves[x])} />
      </div>
      <div ref={ref} className="tu-draw" style={{ height: H }}>
        <svg viewBox={`0 0 ${w} ${H}`} width={w} height={H} role="group" aria-label={`Fan speed for the ${part}'s heat`}>
          <Grid s={s} w={w} />
          <g className="tu-games"><rect x={s.x(low)} width={Math.max(0, s.x(high) - s.x(low))} y={PAD.top} height={H - PAD.top - PAD.bottom} /><text x={(s.x(low) + s.x(high)) / 2} y={H - PAD.bottom - 8} textAnchor="middle">Games</text></g>
          {tool.slows <= X1 && <g className="tu-slows"><line x1={s.x(tool.slows)} x2={s.x(tool.slows)} y1={PAD.top} y2={H - PAD.bottom} /><text x={s.x(tool.slows) + 6} y={H - PAD.bottom - 8}>{tool.slows}° slows</text></g>}
          <path className="tu-dots" d={seen} />
          <path className="tu-now" d={path(s, line)} />
          <path className="tu-try" d={path(s, [{ temp: X0, duty: p[0].duty }, ...p, { temp: X1, duty: p[last].duty }])} />
          {live && <g className="tu-live" style={{ transform: `translate(${s.x(live.temp).toFixed(1)}px, ${s.y(live.duty).toFixed(1)}px)` }}><circle r="6.5" /></g>}
          {p.map((_, i) => <Point key={i} i={i} of={p} s={s} onMove={(to) => set(movePoint(p, i, to, tool.limits))} onHome={() => set((startOf(tool) as CurveAt).points)} />)}
        </svg>
      </div>
    </>
  );
}
function Point({ i, of, s, onMove, onHome }: { i: number; of: readonly CurvePoint[]; s: Scale; onMove: (to: CurvePoint) => void; onHome: () => void }) {
  const q = of[i], last = i === of.length - 1;
  const drag = useDrag(() => [s.x(q.temp), s.y(q.duty)], (x, y) => onMove({ temp: s.temp(x), duty: s.duty(y) }));
  // Each says its own figures, where the line leaves room: over it on the way up, beside the last one, under a point close to the one before.
  const close = i > 0 && !last && s.x(q.temp) - s.x(of[i - 1].temp) < 76, place = last ? { x: -12, y: 4, textAnchor: "end" as const } : close ? { x: 6, y: 22, textAnchor: "start" as const } : { x: 0, y: -13, textAnchor: i ? "end" as const : "middle" as const };
  return (
    <g className="tu-point" tabIndex={0} role="slider" aria-label={`Point ${i + 1} of ${of.length}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={q.duty} aria-valuetext={`${q.temp} degrees, ${q.duty}%`} transform={`translate(${s.x(q.temp).toFixed(1)} ${s.y(q.duty).toFixed(1)})`}
      {...drag} onKeyDown={(e) => byKeys(e, { step: (dx, dy) => onMove({ temp: q.temp + (Math.abs(dx) > 1 ? 0 : dx), duty: q.duty + dy }), home: onHome })}>
      <circle className="tu-hit" r="22" /><circle className="tu-knob" r="7" /><text {...place}>{q.temp}° {q.duty}%</text>
    </g>
  );
}

export function curveFigs(tool: Tool, at: CurveAt): Fig[] {
  const dots = tool.fans[0].dots, end = at.points[at.points.length - 1], held = Math.round(dutyOn(at.points, tool.games[1]));
  const was = rpmFor(dots, tool.held), rpm = rpmFor(dots, held), db = was && rpm ? -quieterBy(was, rpm) : undefined;
  const now = nowLine(dots), flat = now.find((q) => q.duty >= 99);
  return [
    { name: "In games", ...(rpm ? { value: count(rpm), unit: "rpm" } : { value: held, unit: "%" }), note: was ? `now ${count(was)}${rpm ? "" : " rpm"}` : `now ${tool.held}%` },
    { name: "Sound there", ...(db === undefined ? { value: "?", note: "Never ran that fast" } : Math.abs(db) < 0.6 ? { value: "Same" } : { value: plus(db), unit: "dB", note: "about" }) },
    { name: "Flat out at", value: end.temp, unit: "°C", note: flat ? `now ${flat.temp}°` : "now never" },
  ];
}

/** Which heat the case fans answer. Their duty is one line against the heat they follow, and a cloud against the other. */
export function FollowTool({ tool }: { tool: Follow }) {
  const { ref, px } = useWidth<HTMLDivElement>(), [heat, setHeat] = useState<Heat>("gpu");
  const w = px || 640, s = useMemo(() => scale(w), [w]);
  return (
    <>
      <div className="tu-top"><Choice label="Fan speed against which heat" says="Against" picks={[{ id: "cpu" as Heat, text: "Processor" }, { id: "gpu" as Heat, text: "Card" }]} at={heat} onPick={setHeat} /></div>
      <div ref={ref} className="tu-draw" style={{ height: H }}>
        <svg viewBox={`0 0 ${w} ${H}`} width={w} height={H} role="img" aria-label={`The case fans' setting against the ${heat === "gpu" ? "card" : "processor"}'s heat`}>
          <Grid s={s} w={w} />
          {(["cpu", "gpu"] as const).map((h) => <path key={h} className={`tu-dots is-strong${h === heat ? "" : " is-off"}`} d={dotsOf(s, tool[h])} />)}
        </svg>
      </div>
    </>
  );
}
export const followFigs = (tool: Follow): Fig[] => [{ name: "Card in games", value: tool.watts.gpu, unit: "W", note: "no fan follows it" }, { name: "Processor", value: tool.watts.cpu, unit: "W", note: "they follow this" }];
