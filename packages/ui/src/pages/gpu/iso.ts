// A small drawing kit for a board seen from above and in front: millimetres in, flat SVG paths out. No 3D engine.
// x runs along the card from its bracket, y toward the slot, z up off the board.
const A = [0.97, 0.13], B = [-0.4, 0.45], Z = 0.92;
export type Pt = [x: number, y: number, z?: number];

export interface Iso {
  /** A place on the board, in the drawing's own units. */
  at: (x: number, y: number, z?: number) => [number, number];
  /** Drawing units to a millimetre. */
  s: number;
  poly: (pts: Pt[]) => string;
  line: (pts: Pt[]) => string;
  /** A block standing on z: its front, its right side and its top, each a path. */
  box: (x: number, y: number, w: number, d: number, h: number, z?: number) => { front: string; side: string; top: string };
  /** The matrix that lays a circle of the board on the drawing. */
  circle: (x: number, y: number, z?: number) => string;
}

/** The CSS matrix that lays an upright square on the board, for a fan the browser turns by itself. */
export const FLAT = `matrix(${A[0]}, ${A[1]}, ${B[0]}, ${B[1]}, 0, 0)`;

/** Sized and placed so that all of `span` fits a box of the drawing. */
export function isoFor(span: Pt[], into: { x: number; y: number; w: number; h: number }, most: number): Iso {
  const raw = span.map(([x, y, z = 0]) => [x * A[0] + y * B[0], x * A[1] + y * B[1] - z * Z]);
  const [x0, x1, y0, y1] = [Math.min(...raw.map((p) => p[0])), Math.max(...raw.map((p) => p[0])), Math.min(...raw.map((p) => p[1])), Math.max(...raw.map((p) => p[1]))];
  const s = Math.min(most, into.w / (x1 - x0), into.h / (y1 - y0));
  const ox = into.x + (into.w - s * (x1 - x0)) / 2 - s * x0, oy = into.y + (into.h - s * (y1 - y0)) / 2 - s * y0;
  const at = (x: number, y: number, z = 0): [number, number] => [ox + s * (x * A[0] + y * B[0]), oy + s * (x * A[1] + y * B[1]) - s * z * Z];
  const run = (pts: Pt[]) => pts.map((p) => at(...p).map((v) => v.toFixed(1)).join(" ")).join("L");
  const poly = (pts: Pt[]) => `M${run(pts)}Z`;
  return {
    at, s, poly, line: (pts) => `M${run(pts)}`,
    box: (x, y, w, d, h, z = 0) => ({
      front: poly([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]]),
      side: poly([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]]),
      top: poly([[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]]),
    }),
    circle: (x, y, z = 0) => { const [cx, cy] = at(x, y, z); return `matrix(${[s * A[0], s * A[1], s * B[0], s * B[1], cx, cy].map((v) => +v.toFixed(3)).join(" ")})`; },
  };
}
