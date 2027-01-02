// The light inside the 3D PC as it's shown (gi/volume.ts): each better answer eases in, and a PC seen a moment ago on
// another page has its light at once.
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type { BakeJob, Baked, FloorSpec, Grid } from "../src/gi/bake";
import { createBaker, guess, showLight } from "../src/gi/volume";

const grid: Grid = { min: [0, 0, 0], max: [1, 1, 1], n: [2, 2, 2] }, floor: FloorSpec = { x0: 0, z0: 0, w: 1, d: 1, nx: 8, nz: 8, y: 0 };
const even = (v: number): Baked => ({ light: new Float32Array(32).fill(v), lean: new Float32Array(32), floor: new Float32Array(64) });
const seen = (t: THREE.Data3DTexture) => THREE.DataUtils.fromHalfFloat((t.image.data as unknown as Uint16Array)[0]);

describe("the light inside the 3D PC, as it's shown", () => {
  it("eases from one answer to the next, never in one frame, and stops there", () => {
    const shown = showLight(even(0), grid, floor);
    shown.to(even(1));
    const steps = [seen(shown.light)];
    for (let i = 0; i < 200 && shown.step(1 / 60); i++) steps.push(seen(shown.light));
    expect(steps[0]).toBe(0);
    expect(Math.max(...steps.slice(1).map((v, i) => v - steps[i]))).toBeLessThan(0.06);
    expect(seen(shown.light)).toBe(1);
    expect(shown.step(1)).toBe(false);
  });

  it("starts an answer that comes mid-way from what shows, with no jump back", () => {
    const shown = showLight(even(0), grid, floor);
    shown.to(even(1));
    for (let i = 0; i < 20; i++) shown.step(1 / 60);
    const before = seen(shown.light);
    shown.to(even(2));
    expect(seen(shown.light)).toBeCloseTo(before, 2);
  });

  it("stands in with a shadow that's gone before the floor's edge", () => {
    const f = guess(grid, { top: 1, side: 1, floor: 1, key: { dir: [0, 1, 0], cos: 0.9, glow: 1 } }, [], floor).floor;
    expect(f[3 * 8 + 3]).toBeGreaterThan(0.2);
    expect(f[0]).toBeLessThan(0.01);
  });
});

describe("working the light out", () => {
  let asked: { id: number }[], reply: (m: unknown) => void;
  beforeEach(() => {
    asked = [];
    vi.stubGlobal("Worker", class { onmessage: ((e: { data: unknown }) => void) | null = null; constructor() { reply = (data) => this.onmessage?.({ data }); } postMessage(m: { id: number }) { asked.push(m); } terminate() {} });
  });
  const job = (x: number): BakeJob => ({ soup: { tri: new Float32Array(9).fill(x), mat: new Uint16Array(1), mats: new Float32Array(4) }, lamps: [], sky: { top: 1, side: 1, floor: 1, key: { dir: [0, 1, 0], cos: 1, glow: 0 } }, grid, floor, rays: 0, bounces: 1 });

  it("remembers the last PCs, so the same one on another page needs no second wait, and a changed one is worked out anew", () => {
    const got: boolean[] = [], baker = createBaker((_b, done) => got.push(done));
    expect(baker.start(job(1), [1, 2])).toBeUndefined();
    for (const _ of [1, 2]) reply({ id: asked[0].id, ...even(1) });
    expect(got).toEqual([false, true]);
    expect(createBaker(() => {}).start(job(1), [1, 2])?.light[0]).toBe(1);
    expect(baker.start(job(2), [1, 2])).toBeUndefined();
    expect(asked).toHaveLength(2);
  });
});
