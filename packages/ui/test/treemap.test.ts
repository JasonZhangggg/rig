import { describe, expect, it } from "vitest";
import { treemap } from "../src/pages/drives/treemap";

const LABEL = { w: 68, h: 50 };
describe("the blocks of what's on a drive", () => {
  it("are as large as what they stand for, and fill the space with no two over each other", () => {
    const gb = [487, 224, 160, 39, 34], total = 944, w = 390, h = 320, boxes = treemap(gb, w, h, LABEL);
    for (const b of boxes) expect((b.w * b.h) / (w * h)).toBeCloseTo(gb[b.i] / total, 6);
    for (const a of boxes) {
      expect([a.x, a.y, w - a.x - a.w, h - a.y - a.h].every((n) => n > -0.001)).toBe(true);
      for (const b of boxes) if (a.i < b.i) expect(Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) < 0.001 || Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) < 0.001).toBe(true);
    }
    // Laid so that every one of these has room for its size and name.
    expect(boxes.filter((b) => b.w >= LABEL.w && b.h >= LABEL.h)).toHaveLength(5);
  });

  it("has none where there's nothing, or nowhere to draw it", () => {
    expect([treemap([], 300, 200, LABEL), treemap([0, 0], 300, 200, LABEL), treemap([5], 0, 200, LABEL)]).toEqual([[], [], []]);
    expect(treemap([5, 0], 300, 200, LABEL)).toEqual([{ x: 0, y: 0, w: 300, h: 200, i: 0 }]);
  });
});
