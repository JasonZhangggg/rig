import { describe, expect, it } from "vitest";
import { cases } from "@rig/core";

const { northSlats, northGlassSplit } = await import("../src/case3d");

// Measured from Fractal Design's photos of the North (charcoal black, glass side): 10 walnut bars about
// 9.5 mm wide with gaps the same width, inside a black frame; the glass covers the back ~343 mm of 447.
describe("the Fractal North in the 3D view matches the real case", () => {
  const north = cases["fractal-north"];
  const W = north.w / 100, H = north.h / 100, D = north.d / 100;

  it("has 10 front bars as wide as their gaps, inside the frame", () => {
    const { side, bar, xs, y0, y1 } = northSlats(W, H);
    expect(xs).toHaveLength(10);
    expect(bar * 100).toBeGreaterThan(9);
    expect(bar * 100).toBeLessThan(10);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1] - bar).toBeCloseTo(bar, 6);
    expect(xs[0] - bar / 2).toBeCloseTo(-W / 2 + side, 6);
    expect(xs[xs.length - 1] + bar / 2).toBeCloseTo(W / 2 - side, 6);
    expect(y0).toBeGreaterThan(0.05);
    expect(y1).toBeLessThan(H);
  });

  it("has glass over the back of the side only, with steel in front", () => {
    const steel = (D / 2 - northGlassSplit(D)) * 100;
    expect(steel).toBeGreaterThan(95);
    expect(steel).toBeLessThan(115);
  });
});
