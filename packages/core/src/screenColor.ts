// Colors as the eye sees them (the CIE 1931 map): the edge of what's visible, the spaces screens are held against, and
// what of it a page can draw.

export type Point = readonly [x: number, y: number];

/** Red, green and blue on the CIE 1931 map: sRGB (IEC 61966-2-1), Display P3 (SMPTE EG 432-1), Adobe RGB (1998), and BT.2020 (ITU-R). */
export const colorSpaces = {
  srgb: [[0.64, 0.33], [0.3, 0.6], [0.15, 0.06]],
  p3: [[0.68, 0.32], [0.265, 0.69], [0.15, 0.06]],
  adobe: [[0.64, 0.33], [0.21, 0.71], [0.15, 0.06]],
  bt2020: [[0.708, 0.292], [0.17, 0.797], [0.131, 0.046]],
} as const satisfies Record<string, readonly Point[]>;
export type ColorSpace = keyof typeof colorSpaces;

/** Which side of the line from a to b a point is on. Red, green, blue go round against the clock, so inside is positive. */
export const edgeSide = (a: Point, b: Point, p: Point) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

/** The pure colors by wavelength, 380 to 700 nm: the CIE 1931 2° observer's (ISO 11664-1), every 10 nm and closer where it bends. */
export const spectrum: readonly Point[] = [
  [0.1741, 0.005], [0.1738, 0.0049], [0.1733, 0.0048], [0.1726, 0.0048], [0.1714, 0.0051], [0.1689, 0.0069], [0.1644, 0.0109], [0.1566, 0.0177], [0.144, 0.0297], [0.1241, 0.0578],
  [0.0913, 0.1327], [0.0687, 0.2007], [0.0454, 0.295], [0.0235, 0.4127], [0.0082, 0.5384], [0.0039, 0.6548], [0.0139, 0.7502], [0.0389, 0.812], [0.0743, 0.8338], [0.1142, 0.8262],
  [0.1547, 0.8059], [0.2296, 0.7543], [0.3016, 0.6923], [0.3731, 0.6245], [0.4441, 0.5547], [0.5125, 0.4866], [0.5752, 0.4242], [0.627, 0.3725], [0.6658, 0.334], [0.6915, 0.3083], [0.7079, 0.292], [0.719, 0.2809], [0.726, 0.274], [0.7347, 0.2653],
];

/** Whether a point is inside a shape on the map. */
export function insideOf(shape: readonly Point[], [x, y]: Point): boolean {
  let on = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [ax, ay] = shape[i], [bx, by] = shape[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) on = !on;
  }
  return on;
}

/** A point of the map as the brightest color a page can draw for it, 0 to 255. Past sRGB it's only an idea of it. */
export function pageColor([x, y]: Point): [number, number, number] {
  const X = x / y, Z = (1 - x - y) / y;
  const linear = [3.2406 * X - 1.5372 - 0.4986 * Z, -0.9689 * X + 1.8758 + 0.0415 * Z, 0.0557 * X - 0.204 + 1.057 * Z].map((v) => Math.max(0, v));
  const most = Math.max(...linear) || 1;
  return linear.map((v) => { const n = v / most; return Math.round(255 * (n <= 0.0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - 0.055)); }) as [number, number, number];
}
