// The graphics card itself, its cooler lifted off, with each reading beside the part it belongs to. Pressing a part, the
// words beside it or the row of places under it is one choice. What moves says something: the fans turn at a twentieth of
// their real speed, a mark goes by for every 25 W, and the chip lights with its work.
import { memo, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { formatTemp, type GpuNow } from "@rig/core";
import { useWidth } from "../../chart";
import type { PlaceState } from "../../components/sheet";
import { LookMark } from "../../components/sheet/parts";
import { useTip } from "../../components/Tip";
import { useLoops, type Loops } from "../../motion";
import { useTempUnit } from "../../state";
import { H, W, wires, type CardShape, type Fan } from "./cardShape";
import { FLAT, type Pt } from "./iso";

export type PlaceId = "chip" | "memory" | "power" | "cooling" | "slot" | "driver";
/** What's said beside a part: its name, its figure, and a line or two under it. */
export interface Callout { id: PlaceId; name: string; big?: boolean; value?: ReactNode; unit?: string; under?: ReactNode[]; warn?: { text: string; quiet?: boolean } }

const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;
/** Drawing units as a share of its width, so marks keep their place at any size with nothing measured. */
const cq = (v: number) => `${((v / W) * 100).toFixed(3)}cqw`;

export function OpenCard({ shape, now, callouts, place, still }: {
  shape: CardShape; now: GpuNow; callouts: readonly Callout[]; place: PlaceState;
  /** The readings aren't live, so nothing moves and they're grey. */
  still: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const loops = useLoops(box);
  const [over, setOver] = useState<PlaceId | null>(null);
  const tip = useTip();
  const has = useMemo(() => new Set(callouts.map((c) => c.id)), [callouts]);
  const at = (e: PointerEvent) => (e.target instanceof Element ? (e.target.closest<HTMLElement>("[data-at]")?.dataset.at as PlaceId | undefined) : undefined) ?? null;
  const point = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    const id = at(e);
    if (id !== over) setOver(id);
    const part = e.target instanceof Element ? e.target.closest("svg [data-at]") : null;
    if (part && id) { if (id !== over) tip.show(part, TIPS[id]); } else tip.hide();
  };
  return (
    <div ref={box} className={`gc${still ? " is-still" : ""}`} data-kind={shape.kind} data-on={place.at} data-over={over ?? undefined} onPointerOver={point} onPointerLeave={() => { setOver(null); tip.hide(); }}
      onClick={(e) => { const id = at(e as unknown as PointerEvent); if (id && has.has(id)) place.pick(id); }}>
      <div className="gc-draw" aria-hidden="true">
        <div className="gc-in">
          <Board shape={shape} load={still ? undefined : now.load} />
          {!still && <Flow shape={shape} loops={loops} plug={flowPlug(now)} slot={now.slot} />}
          {shape.cooler && <Cooler shape={shape} />}
          {shape.cooler?.fans.map((f, i) => <Rotor key={i} fan={f} shape={shape} loops={loops} rpm={still ? 0 : (now.fans[i] ?? now.fans[0] ?? 0) * (i ? 1 : 1.006)} />)}
          <Leads shape={shape} has={has} />
        </div>
      </div>
      <div className="gc-says">
        {callouts.map((c) => (
          <button key={c.id} type="button" className={`gc-co is-${c.id}${c.big ? " is-big" : ""}`} data-at={c.id} aria-pressed={place.at === c.id}>
            <span className="gc-name">{c.name}{!still && now.hold?.place === c.id && <i className={`gc-hold${now.hold.look ? " is-look" : ""}`}>Holds it back</i>}</span>
            {c.value !== undefined && <b>{c.value}{c.unit && <small>{c.unit}</small>}</b>}
            {c.under?.map((u, i) => <em key={i}>{u}</em>)}
            {c.warn && <em className={c.warn.quiet ? undefined : "is-look"}>{!c.warn.quiet && <LookMark />}{c.warn.text}</em>}
          </button>
        ))}
      </div>
      {tip.node}
    </div>
  );
}

const PLACED = "Small parts sit elsewhere on yours";
const TIPS: Record<PlaceId, { title: string; note: string }> = {
  cooling: { title: "Fans", note: "Drawn at 1/20 of their real speed" }, chip: { title: "Graphics chip", note: "Its light is how busy it is" }, memory: { title: "Memory chips", note: PLACED },
  power: { title: "Power", note: `A mark goes by for every 25 W. ${PLACED}` }, slot: { title: "Slot", note: "Up to 75 W comes through it" }, driver: { title: "Outputs", note: "Where screens plug in" },
};

/** Watts through the plugs: measured, or the whole card's less the slot's. With neither rail known, nothing is drawn moving. */
const flowPlug = (n: GpuNow) => (n.plugs.length ? n.plugs.reduce((s, p) => s + p.watts, 0) : n.watts !== undefined && n.slot !== undefined ? Math.max(0, n.watts - n.slot) : undefined);

const Box = ({ d, c }: { d: { front: string; side: string; top: string }; c: string }) => <><path className={`${c} f`} d={d.front} /><path className={`${c} s`} d={d.side} /><path className={`${c} t`} d={d.top} /></>;
const lid = (s: CardShape, [x, y, w, d]: readonly [number, number, number, number], z: number) => s.iso.poly([[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z]]);

const Board = memo(function Board({ shape: s, load }: { shape: CardShape; load?: number }) {
  // The board is hundreds of paths, drawn once: a reading changes one opacity.
  const drawn = useMemo(() => <BoardParts shape={s} />, [s]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`}>
      {drawn}
      <path className="gc-lit" d={lid(s, s.die, 3.2)} style={{ opacity: load === undefined ? 0 : 0.12 + (Math.min(100, load) / 100) * 0.88 }} />
      <path className="gc-sel is-chip" d={lid(s, s.chip, 1.6)} />
    </svg>
  );
});

function BoardParts({ shape: s }: { shape: CardShape }) {
  const { iso } = s, [long, deep] = s.board, way = wires(s);
  return (
    <>
      <Box c="o1" d={iso.box(-2, -2, long + 2, deep + 4, 2.2, -2.2)} />
      <path className="gc-edge" d={iso.line([[-2, deep + 2], [long, deep + 2], [long, -2]])} />
      {way.plug && <path className="gc-trace" d={iso.line(way.plug)} />}{way.slot && <path className="gc-trace" d={iso.line(way.slot)} />}
      {s.edge && (
        <g data-at="slot">
          <Box c="o1" d={iso.box(30, 105, s.edge, 7, 1.6, -1.8)} />
          <path className="gc-gold" d={Array.from({ length: Math.floor((s.edge - 2) / 3.2) }, (_, i) => lid(s, [31.5 + i * 3.2, 106.5, 2, 5.5], 0)).join("")} />
          <path className="gc-sel is-slot" d={lid(s, [30, 104, s.edge, 8.5], 0)} />
        </g>
      )}
      {(s.plugs.length > 0 || s.stages.length > 0) && (
        <g data-at="power">
          {s.stages.map(([x, y, w, d]) => <g key={`${x} ${y}`}><Box c="o3" d={iso.box(x, y, w, d, 5)} /><Box c="o2" d={iso.box(x + 11, y + 1, 5, 7, 1.6)} /></g>)}
          {s.plugs.map((p, i) => <Plug key={i} s={s} at={p.at} wide={p.kind === "16-pin" || p.kind === "12-pin" ? 6 : p.kind === "6-pin" ? 3 : 4} />)}
          {s.stages.length > 0 && <path className="gc-sel is-power" d={lid(s, [s.stages[0][0] - 2, 13, 20, 84], 0)} />}
          {s.plugs.map((p, i) => <path key={i} className="gc-sel is-power is-plug" d={lid(s, p.at, 11)} />)}
        </g>
      )}
      {!s.stacked && s.memory.length > 0 && <g data-at="memory">{s.memory.map((m) => <Box key={m.join()} c="o2" d={iso.box(...m, 2)} />)}{s.memory.map((m) => <path key={m.join()} className="gc-sel is-memory" d={lid(s, m, 2)} />)}</g>}
      <g data-at="chip"><Box c="o3" d={iso.box(...s.chip, 1.6)} /><Box c="o4 die" d={iso.box(...s.die, 1.6, 1.6)} /></g>
      {s.stacked && <g data-at="memory">{s.memory.map((m) => <Box key={m.join()} c="o4" d={iso.box(...m, 2, 1.6)} />)}{s.memory.map((m) => <path key={m.join()} className="gc-sel is-memory" d={lid(s, m, 3.6)} />)}</g>}
      {s.kind === "card" && (
        <g data-at="driver">
          <Box c="o4" d={iso.box(-9, -8, 3, 122, 1)} />
          <path className="o4 f" d={iso.poly([[-9, 114, 0], [-9, -8, 0], [-9, -8, 13], [-9, 114, 13]])} />
          {!s.outputs.length && <path className="gc-sel is-driver" d={iso.poly([[-9, 114, 0], [-9, -8, 0], [-9, -8, 13], [-9, 114, 13]])} />}
          {s.outputs.map((o) => <Box key={o[1]} c="o4" d={iso.box(...o, 7)} />)}{s.outputs.map((o) => <path key={o[1]} className="gc-sel is-driver" d={lid(s, o, 7)} />)}
        </g>
      )}
    </>
  );
}

const Plug = ({ s, at, wide }: { s: CardShape; at: readonly [number, number, number, number]; wide: number }) => {
  const [x, y, w] = at, step = (w - 3) / wide, pin = Math.min(3.2, step - 0.8);
  return <><Box c="o1" d={s.iso.box(...at, 11)} /><path className="gc-pins" d={Array.from({ length: wide * 2 }, (_, i) => lid(s, [x + 2 + (i % wide) * step, y + 2 + (i >= wide ? 5 : 0), pin, 3.2], 11.1)).join("")} /></>;
};

const Cooler = memo(function Cooler({ shape: s }: { shape: CardShape }) {
  const c = s.cooler!, { iso } = s, top = c.z + c.thick, x1 = c.from + c.length, y1 = c.y + c.depth, fins = Math.floor((c.length - 8) / 5);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="gc-over">
      <g data-at="cooling">
        <Box c="o1" d={iso.box(c.from, c.y, c.length, c.depth, c.thick, c.z)} />
        <path className="gc-fins" d={Array.from({ length: fins }, (_, i) => iso.line([[c.from + 4 + i * 5, y1, c.z + 2], [c.from + 4 + i * 5, y1, top - 4]])).join("")} />
        {c.fans.map((f, i) => <circle key={i} className="gc-well" r={f.r + 2.5} transform={iso.circle(f.x, f.y, top)} />)}
        <path className="gc-edge" d={iso.line([[c.from, y1, top], [x1, y1, top], [x1, c.y, top]])} />
        <path className="gc-sel is-cooling" d={iso.poly([[c.from, c.y, top], [x1, c.y, top], [x1, y1, top], [c.from, y1, top]])} />
      </g>
    </svg>
  );
});

const BLADES = Array.from({ length: 9 }, (_, i) => i * 40);
/** A fan, laid on the cooler and turned by the browser itself. */
const Rotor = memo(function Rotor({ fan: f, shape: s, loops, rpm }: { fan: Fan; shape: CardShape; loops: Loops; rpm: number }) {
  const ref = useRef<SVGSVGElement>(null), loop = useRef<ReturnType<Loops["add"]>>();
  useEffect(() => { const l = loop.current = loops.add(ref.current!, [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], 1000); return l.stop; }, [loops]);
  useEffect(() => { loop.current?.pace(rpm / 60 / 20); }, [rpm]);
  const [x, y] = s.iso.at(f.x, f.y, s.cooler!.z + s.cooler!.thick), wide = f.r * 2 * s.iso.s, d = cq(wide), back = cq(-wide / 2);
  return (
    <div className="gc-fan" style={{ left: pct(x, W), top: pct(y, H) }}>
      <i style={{ width: d, height: d, margin: `${back} 0 0 ${back}`, transform: FLAT }}>
        <svg ref={ref} viewBox="-50 -50 100 100">{BLADES.map((a) => <path key={a} className="gc-blade" transform={`rotate(${a})`} d="M-5 -13C-13 -24 -13 -38 -4 -48.5C4 -49.5 10 -48.5 15 -46.5C6 -37 4 -25 7 -12Z" />)}<circle className="gc-hub" r="15" /><circle className="gc-tick" r="4" cy="-8" /></svg>
      </i>
    </div>
  );
});

/** How far apart the marks are, in the drawing's units. One goes by for every 25 W a second. */
const APART = 26, WATTS = 25;
function Flow({ shape, loops, plug, slot }: { shape: CardShape; loops: Loops; plug?: number; slot?: number }) {
  const way = useMemo(() => wires(shape), [shape]);
  return <>{way.plug && plug !== undefined && <Marks shape={shape} loops={loops} way={way.plug} watts={plug} />}{way.slot && slot !== undefined && <Marks shape={shape} loops={loops} way={way.slot} watts={slot} />}</>;
}
const Marks = memo(function Marks({ shape, loops, way, watts }: { shape: CardShape; loops: Loops; way: Pt[]; watts: number }) {
  // Its way in pixels: in cqw, the browser draws a frame now and then with a mark in the drawing's corner.
  const [ref, wide] = useWidth<HTMLDivElement>(W), run = useRef<ReturnType<Loops["add"]>[]>([]);
  const { frames, n } = useMemo(() => {
    const pts = way.map((p) => shape.iso.at(...p)), far = pts.map((p, i) => (i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0));
    const all = far.reduce((a, b) => a + b, 0);
    // The last stop has to be exactly 1. Short of it by a rounding error, the browser adds an end of its own and a mark flies to the corner.
    let gone = 0;
    return { n: Math.max(2, Math.round(all / APART)), frames: pts.map((p, i) => ({ transform: `translate(${((p[0] / W) * wide).toFixed(1)}px, ${((p[1] / W) * wide).toFixed(1)}px)`, offset: ((gone += far[i]), i === pts.length - 1 ? 1 : Math.min(1, gone / all)) })) };
  }, [shape, way, wide]);
  useEffect(() => {
    run.current = [...ref.current!.children].map((el, i) => loops.add(el, frames, n * 1000, { delay: -i * 1000 }));
    return () => { run.current.forEach((l) => l.stop()); run.current = []; };
  }, [loops, frames, n]);
  // Never quite still while the card is on: some power always comes in.
  useEffect(() => { run.current.forEach((l) => l.pace(Math.max(0.05, watts / WATTS))); }, [watts, frames, n]);
  return <div ref={ref} className="gc-marks">{Array.from({ length: n }, (_, i) => <i key={i} style={{ transform: frames[0].transform }} />)}</div>;
});

/** A thin line from each part to its words. */
const Leads = memo(function Leads({ shape: s, has }: { shape: CardShape; has: ReadonlySet<PlaceId> }) {
  const at = (x: number, y: number, z = 0) => s.iso.at(x, y, z), lines: [PlaceId, [number, number][]][] = [];
  const add = (id: PlaceId, x: number, y: number, bend: (p: [number, number]) => [number, number][], p: [number, number]) => { if (has.has(id)) lines.push([id, [[x, y], ...bend(p), p]]); };
  const [cx, , cs] = s.chip;
  if (s.cooler) { const f = s.cooler.fans[0]; add("cooling", 112, 58, (p) => [[p[0] - 34, 58]], f ? at(f.x - f.r + 4, f.y, s.cooler.z + s.cooler.thick) : at(s.cooler.from + 12, s.cooler.y + s.cooler.depth / 2, s.cooler.z + s.cooler.thick)); }
  add("chip", 112, 255, (p) => [[p[0] - 130, 255]], at(cx + cs * 0.25, 58, 3));
  const plug = s.plugs[0]?.at;
  if (plug) add("power", 846, 112, (p) => [[834, 112], [834, p[1]]], at(plug[0] + plug[2], 2, 11));
  const mem = s.memory.filter((m) => m[0] > cx).sort((a, b) => b[1] - a[1])[0] ?? s.memory[0];
  if (mem) add("memory", 846, 300, (p) => [[p[0] + 28, 300]], at(mem[0] + 14, mem[1] + 7, 2));
  if (s.edge) add("slot", 846, 416, (p) => [[p[0] + 26, 416]], at(30 + s.edge, 109));
  if (s.outputs.length) add("driver", 112, 405, (p) => [[p[0] - 30, 405]], at(-6, 80, 7));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="gc-over gc-leads">
      {lines.map(([id, pts]) => { const [x, y] = pts[pts.length - 1]; return <g key={id} className={`is-${id}`}><path d={`M${pts.map((p) => p.map((v) => v.toFixed(1)).join(" ")).join("L")}`} /><circle cx={x} cy={y} r="3.5" /></g>; })}
    </svg>
  );
});

/** The temperature in the person's own unit, for a callout. */
export function useDegrees() { const unit = useTempUnit(); return (c: number) => ({ value: formatTemp(c, unit, { mark: "none" }), unit: unit === "f" ? "°F" : "°C" }); }
