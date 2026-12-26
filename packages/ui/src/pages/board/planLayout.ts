// Where things go in the drawing of a motherboard from above: the board in its frame, and the names either side of it,
// spread so none touch. Positions are millimetres of the board and shares of the frame's height, so nothing is measured
// and the same drawing fits every width.
import type { BoardItem, BoardShape } from "@rig/core";

/** The frame a board is drawn in, as the drawing's own pixels on a wide page. A small board is drawn larger, up to its width. */
const HIGH = 536, WIDE = 460;
/** Room between the board and the names beside it. */
export const GUTTER = 12;

export interface Frame { w: number; h: number; /** Room over and under the board. */ top: number }
export function frameOf(b: Pick<BoardShape, "w" | "h">): Frame {
  const h = Math.max(b.h, (b.w * HIGH) / WIDE);
  return { w: b.w, h, top: (h - b.h) / 2 };
}

export const centre = (i: Pick<BoardItem, "u" | "v" | "w" | "h">): [number, number] => [i.u + i.w / 2, i.v + i.h / 2];

type Spot = Pick<BoardItem, "u" | "v" | "w" | "h">;
export const covered = (b: BoardShape, [u, v]: [number, number], room: number) => b.items.some((i) => u > i.u - room && u < i.u + i.w + room && v > i.v - room && v < i.v + i.h + room);
/** The coin cell: where the manual's drawing has it, else where the 3D board puts it (board3d.ts). None on a board with no room there. */
export function batteryAt(b: BoardShape): Spot | undefined {
  const read = b.items.find((i) => /^settings battery$/i.test(i.label));
  if (read) return read;
  return b.h > 280 && !covered(b, [120, 268], 3) ? { u: 110, v: 258, w: 20, h: 20 } : undefined;
}
/** The sound circuit's capacitors, in the bottom rear corner as the 3D board has them. */
export const soundCaps = (b: BoardShape): [number, number][] => ([[12, 262], [22, 262], [32, 262], [12, 276], [22, 276], [32, 276]] as [number, number][]).filter((p) => p[1] < b.h - 10 && !covered(b, p, 3));

export interface Named { id: string; /** Where its line goes. Without one it stands at the foot, with no line. */ at?: [number, number]; side?: "left" | "right" }
export interface Placed { id: string; side: "left" | "right"; /** Its first line's middle, as a share of the frame's height. */ y: number }

/** Two names this far apart never touch, at the smallest the drawing gets (444 px high). */
const STEP = 9.6, FIRST = 3, LAST = 94;
const MOST = Math.floor((LAST - FIRST) / STEP) + 1;

/** Each name beside the board, as near its place as the others allow, in the order of their places. */
export function spread(names: readonly Named[], b: BoardShape): Placed[] {
  const frame = frameOf(b), y = (n: Named) => (n.at ? ((n.at[1] + frame.top) / frame.h) * 100 : 100);
  const sides = { left: [] as Named[], right: [] as Named[] };
  for (const n of names) sides[n.side ?? ((n.at?.[0] ?? b.w) < b.w * 0.55 ? "left" : "right")].push(n);
  // Past what fits, the ones nearest the middle cross over.
  for (const [from, to] of [["left", "right"], ["right", "left"]] as const) {
    while (sides[from].length > MOST && sides[to].length < MOST) {
      const off = (n: Named) => (n.at ? Math.abs(n.at[0] - b.w / 2) : Infinity), one = sides[from].reduce((a, n) => (off(n) < off(a) ? n : a));
      sides[from] = sides[from].filter((n) => n !== one);
      sides[to].push(one);
    }
  }
  return (["left", "right"] as const).flatMap((side) => {
    const list = sides[side].map((n) => ({ id: n.id, side, y: Math.max(FIRST, y(n)) })).sort((a, z) => a.y - z.y);
    for (let i = 1; i < list.length; i++) list[i].y = Math.max(list[i].y, list[i - 1].y + STEP);
    for (let i = list.length - 1, most = LAST; i >= 0; i--, most -= STEP) list[i].y = Math.min(list[i].y, most);
    return list;
  });
}

const between = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
/** Where a name's line ends on its item: just inside the edge that faces the name, as level with it as the item allows. */
export const nearest = (i: Spot, p: Placed, f: Frame): [number, number] => {
  const y = (p.y / 100) * f.h - f.top, inset = Math.min(4, i.w / 2);
  return [p.side === "left" ? i.u + inset : i.u + i.w - inset, between(y, i.v + 5, i.v + i.h - 5)];
};

export const FORM: Record<BoardShape["form"], string> = { atx: "ATX", matx: "micro-ATX", itx: "Mini-ITX", eatx: "E-ATX" };
/** Whether Rig knows where this board's slots are, from its own record or the manual's drawing. */
export const isKnown = (b: BoardShape) => b.source !== "generic" && b.source !== "estimated";
