// The light inside the 3D PC's case, worked out from its shapes (gi/bake.ts): what a person sees of it is that the inside
// is brighter by the glass than behind a part, that a white wall lights what's beside it, and that the PC shades the
// floor under it and not the floor around it.
import { describe, expect, it } from "vitest";
import { bake, type BakeJob } from "../src/gi/bake";

/** Two triangles whose front faces the point `to`. */
const quad = (a: number[], b: number[], c: number[], d: number[], to: number[]) => {
  const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  return n.reduce((s, v, i) => s + v * (to[i] - a[i]), 0) > 0 ? [...a, ...b, ...c, ...a, ...c, ...d] : [...a, ...c, ...b, ...a, ...d, ...c];
};
/** A sheet with two faces a hair apart, as the case's steel has. */
const sheet = (a: number[], b: number[], c: number[], d: number[], axis: number) => [-1, 1].flatMap((s) => { const by = (p: number[]) => p.map((v, i) => (i === axis ? v + s * 0.01 : v)); return quad(by(a), by(b), by(c), by(d), a.map((v, i) => (i === axis ? s * 99 : v))); });
/** A box open toward -x, 2 wide, 2 tall and 2 deep, with a closed cover over its lowest part. */
const walls = [
  sheet([1, 0, -1], [1, 2, -1], [1, 2, 1], [1, 0, 1], 0), sheet([-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1], 1), sheet([-1, 2, -1], [-1, 2, 1], [1, 2, 1], [1, 2, -1], 1),
  sheet([-1, 0, -1], [-1, 2, -1], [1, 2, -1], [1, 0, -1], 2), sheet([-1, 0, 1], [1, 0, 1], [1, 2, 1], [-1, 2, 1], 2), sheet([-0.9, 0.7, -1], [-0.9, 0.7, 1], [1, 0.7, 1], [1, 0.7, -1], 1), sheet([-0.9, 0, -1], [-0.9, 0, 1], [-0.9, 0.7, 1], [-0.9, 0.7, -1], 0),
].flat();
const job = (color: number, more: Partial<BakeJob> = {}): BakeJob => ({
  soup: { tri: new Float32Array(walls), mat: new Uint16Array(walls.length / 9), mats: new Float32Array([color, color, color, 0]) }, lamps: [],
  sky: { top: 1, side: 1, floor: 1, key: { dir: [0, 1, 0], cos: 1, glow: 0 } },
  grid: { min: [-0.95, 0.1, -0.9], max: [0.9, 1.9, 0.9], n: [8, 8, 8] }, floor: { x0: -4, z0: -4, w: 8, d: 8, nx: 32, nz: 32, y: -0.05 }, rays: 64, bounces: 2, ...more,
});
const at = (b: { light: Float32Array }, x: number, y: number, z: number) => b.light[(x + 8 * (y + 8 * z)) * 4];

describe("the light inside the case", () => {
  const white = bake(job(0.85)), black = bake(job(0.03));
  it("falls off from the glass toward the back of the case", () => {
    expect(at(black, 0, 5, 4)).toBeGreaterThan(at(black, 6, 5, 4) * 1.5);
  });
  it("bounces off white walls, so a white case is brighter inside than a black one", () => {
    expect(at(white, 6, 5, 4)).toBeGreaterThan(at(black, 6, 5, 4) * 1.5);
  });
  it("doesn't leak through a closed cover", () => {
    expect(at(white, 4, 1, 4)).toBeLessThan(at(white, 4, 5, 4) * 0.35);
  });
  it("shades the floor under the PC and leaves the floor far from it alone", () => {
    expect(white.floor[16 * 32 + 16]).toBeLessThan(0.3);
    expect(white.floor[1 * 32 + 1]).toBeGreaterThan(0.9);
  });
  it("takes a lamp's light, in its color", () => {
    const lit = bake(job(0.5, { sky: { top: 0, side: 0, floor: 0, key: { dir: [0, 1, 0], cos: 1, glow: 0 } }, lamps: [{ at: [0, 1.8, 0], u: [0.4, 0, 0], v: [0, 0, 0.4], glow: [1, 2, 4] }] }));
    const i = (4 + 8 * (5 + 8 * 4)) * 4;
    expect(lit.light[i + 2]).toBeGreaterThan(lit.light[i] * 2);
    expect(lit.light[i]).toBeGreaterThan(0.005);
  });
});
