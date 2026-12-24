// What the opened card draws, worked out from what Rig knows of it: its size, fans, plugs and outputs from its model, its
// memory chips from the bus width, its die to scale, and its gold edge from the link it's made for. Never a part Rig doesn't
// know it has. The small parts (the power stages, the traces) sit where they usually do, which its hover card says.
import { builtIn, factOf, type GpuShape, type PlugKind, type UnitFacts } from "@rig/core";
import { isoFor, type Iso, type Pt } from "./iso";

export const W = 970, H = 446;
/** card: in a slot, its cooler lifted off. chip: soldered in a laptop, or inside the processor. */
export type CardKind = "card" | "chip";
type Block = [x: number, y: number, w: number, d: number];
export interface Fan { x: number; y: number; r: number }

export interface CardShape {
  kind: CardKind;
  iso: Iso;
  /** The board's length and depth, mm. */
  board: [number, number];
  /** The cooler over it, and its fans. Without fans Rig knows of, it's a plain block. */
  cooler?: { from: number; length: number; y: number; depth: number; z: number; thick: number; fans: Fan[] };
  chip: Block;
  die: Block;
  memory: Block[];
  /** Stacks of HBM sit on the chip's own carrier. */
  stacked: boolean;
  stages: Block[];
  plugs: { kind?: PlugKind; at: Block }[];
  outputs: Block[];
  /** The gold edge's width, mm. */
  edge?: number;
}

/** A plug's length along the card, by the connectors' own drawings, near enough for one seen this small. */
const PLUG: Record<PlugKind, number> = { "8-pin": 22, "6-pin": 17, "16-pin": 20, "12-pin": 20 };
/** The gold fingers of a card with this many lanes, mm. */
const EDGE: Record<number, number> = { 16: 98, 8: 56, 4: 39, 1: 25 };

const text = (u: UnitFacts, id: string) => { const v = factOf(u, id); return typeof v === "string" ? v : undefined; };
const figure = (u: UnitFacts, id: string) => { const v = factOf(u, id); return typeof v === "number" ? v : undefined; };

/** Where memory chips sit around the graphics chip, in the order they're filled: both sides, then over it, then under. */
function ring(n: number, cx: number): Block[] {
  const tall = n >= 12, side = tall ? 4 : Math.min(3, Math.ceil(Math.min(n, 6) / 2)), step = tall ? 20 : 21, from = 54 - ((side - 1) * step) / 2;
  const at: Block[] = [];
  for (let i = 0; i < side; i++) at.push([cx - 56, from + i * step - 7, 16, 14], [cx + 30, from + i * step - 7, 16, 14]);
  at.push([cx - 21, 9, 16, 14], [cx + 6, 9, 16, 14], [cx - 21, 84, 16, 14], [cx + 6, 84, 16, 14]);
  return at.slice(0, n);
}

/** `plugged` and `fans`: how many of each its sensors read, for a card whose model Rig doesn't know. */
export function cardShape(unit: UnitFacts, shape: GpuShape | undefined, kind: CardKind, plugged: number, fans = 0): CardShape {
  const inside = builtIn(unit);
  const type = text(unit, "gpu.memory.type") ?? "", bits = parseInt(text(unit, "gpu.memory.bus") ?? "", 10) || 0, stacked = /HBM/i.test(type);
  const known = shape && shape.source !== "generic" ? shape : undefined;
  const length = kind === "chip" ? 150 : Math.min(330, Math.max(150, shape?.length ?? 240));
  const long = kind === "chip" ? 150 : Math.min(length, 250), deep = kind === "chip" ? 104 : 105;
  const cx = kind === "chip" ? 75 : Math.min(118, long - 82);

  const mm2 = figure(unit, "gpu.die") ?? 300, dw = Math.sqrt(mm2 * 1.35), dd = mm2 / dw;
  const side = Math.max(38, Math.min(62, dw + 22));
  const chip: Block = [cx - side / 2, 52.5 - side / 2, side, side], die: Block = [cx - dw / 2, 52.5 - dd / 2, dw, dd];
  const stacks = bits >= 4096 ? 4 : 2;
  const memory: Block[] = inside || !bits ? [] : stacked
    ? Array.from({ length: stacks }, (_, i): Block => [i % 2 ? die[0] + dw + 2 : die[0] - 10, stacks === 4 ? 52.5 + (i < 2 ? -11 : 1) : 47.5, 8, 10])
    : ring(Math.min(12, Math.round(bits / 32)), cx);

  const right = long - 62, stages: Block[] = kind === "chip" ? [] : [
    ...Array.from({ length: 7 }, (_, i): Block => [right, 15 + i * 11.5, 9, 9]),
    ...(cx >= 110 ? Array.from({ length: 3 }, (_, i): Block => [40, 30 + i * 11.5, 9, 9]) : []),
  ];
  const kinds: (PlugKind | undefined)[] = kind === "chip" ? [] : shape?.ports ? shape.ports.power.map((p) => p.kind) : Array.from({ length: plugged }, () => undefined);
  let x = long - 16;
  const plugs = kinds.map((k) => { const w = k ? PLUG[k] : 22; x -= w; const at: Block = [x, -4, w, 12]; x -= 4; return { kind: k, at }; });
  const n = kind === "chip" ? 0 : shape?.ports?.outputs.length ?? 0;
  const outputs = Array.from({ length: n }, (_, i): Block => [-6, 100 - (i + 1) * Math.min(24, 96 / n) + 3, 15, 17]);
  const lanes = Number(/x(\d+)/.exec(text(unit, "gpu.bus.card") ?? "")?.[1] ?? 16);

  let cooler: CardShape["cooler"];
  if (kind === "card") {
    const depth = Math.min(132, Math.max(92, (shape?.height ?? 112) - 8)), y = 103 - depth, wide = length - 4, count = known?.fans ?? fans;
    const r = count ? Math.min((known?.fanMm || 90) / 2, wide / (2 * count) - 4, depth / 2 - 5) : 0;
    cooler = { from: 2, length: wide, y, depth, z: 76, thick: Math.min(24, Math.max(13, (shape?.thick ?? 40) * 0.38)), fans: Array.from({ length: count }, (_, i) => ({ x: 2 + (wide * (i + 0.5)) / count, y: y + depth / 2, r })) };
  }
  const span: Pt[] = [[-2, -4], [long, -4, plugs.length ? 11 : 0], [long, deep], [-2, deep], ...(kind === "card" ? [[-9, 114], [-9, -8, 13], [-9, 114, 13]] as Pt[] : []),
    ...(cooler ? ([[cooler.from, cooler.y], [cooler.from + cooler.length, cooler.y], [cooler.from + cooler.length, cooler.y + cooler.depth], [cooler.from, cooler.y + cooler.depth]] as const).map(([a, b]): Pt => [a, b, cooler!.z + cooler!.thick]) : [])];
  return {
    kind, iso: isoFor(span, { x: 148, y: 4, w: 700, h: 436 }, kind === "chip" ? 3 : 2.42), board: [long, deep], cooler, chip, die, memory, stacked, stages, plugs, outputs,
    ...(kind === "card" ? { edge: EDGE[lanes] ?? EDGE[16] } : {}),
  };
}

/** The ways power takes to the chip, for the marks that move along them: from the plugs, and from the slot. */
export function wires(s: CardShape): { plug?: Pt[]; slot?: Pt[] } {
  const [chip, , side] = s.chip, first = s.plugs[0]?.at, stage = s.stages[0];
  return {
    ...(first && stage ? { plug: [[first[0] + first[2] / 2, 9], [first[0] + first[2] / 2, 50], [stage[0] + 9, 50], [chip + side, 52]] } : {}),
    ...(s.edge ? { slot: chip > 60 ? [[86, 104], [86, 92], [36, 92], [36, 53], [chip, 53]] : [[86, 104], [86, 92], [chip - 8, 92], [chip - 8, 53], [chip, 53]] } : {}),
  };
}
