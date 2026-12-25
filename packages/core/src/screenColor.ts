// The color spaces a screen is held against, on the CIE 1931 map.

export type Point = readonly [x: number, y: number];

/** Red, green and blue on the CIE 1931 map: sRGB (IEC 61966-2-1), Display P3 (SMPTE EG 432-1), Adobe RGB (1998), and BT.2020 (ITU-R). */
export const colorSpaces = {
  srgb: [[0.64, 0.33], [0.3, 0.6], [0.15, 0.06]],
  p3: [[0.68, 0.32], [0.265, 0.69], [0.15, 0.06]],
  adobe: [[0.64, 0.33], [0.21, 0.71], [0.15, 0.06]],
  bt2020: [[0.708, 0.292], [0.17, 0.797], [0.131, 0.046]],
} as const satisfies Record<string, readonly Point[]>;

/** Which side of the line from a to b a point is on. Red, green, blue go round against the clock, so inside is positive. */
export const edgeSide = (a: Point, b: Point, p: Point) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
