import { describe, expect, it } from "vitest";
import { cases } from "@rig/core";

window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
const { fovFor, insideDrives, soloDistance, rearFanX, sideFanHeights, IO_CLEARANCE } = await import("../src/scene");

const halfWidth = (aspect: number) => Math.tan((fovFor(aspect) * Math.PI) / 360) * aspect;

describe("3D stage framing", () => {
  it("keeps the whole PC in view on a stage taller than it is wide", () => {
    expect(fovFor(1.6)).toBe(32);
    expect(fovFor(1)).toBe(32);
    for (const a of [0.9, 0.6, 0.4]) expect(halfWidth(a)).toBeCloseTo(halfWidth(1), 6);
  });

  it("shows a part alone at the same size whatever its size, a small drive as large as a graphics card", () => {
    // The share of the stage's narrower side that a part's bounds cover.
    const share = (r: number, aspect: number) => {
      const fov = fovFor(aspect), v = (fov * Math.PI) / 360, h = Math.atan(Math.tan(v) * aspect);
      return r / (soloDistance(r, fov, aspect) * Math.tan(Math.min(v, h)));
    };
    for (const aspect of [1.6, 0.8]) {
      const ssd = share(0.17, aspect), gpu = share(1.4, aspect);
      expect(ssd).toBeCloseTo(gpu, 6);
      expect(ssd).toBeGreaterThan(0.7);
      expect(ssd).toBeLessThan(1);
    }
  });
});

describe("drives in the 3D view", () => {
  it("draws every drive inside the case, and none on a USB cable or for volumes Rig couldn't place", () => {
    const d = (model: string, over = {}) => ({ model, media: "hdd" as const, sizeGb: 2000, volumes: [], system: false, fills: [], health: { sev: "ok" as const, text: "Healthy" }, unknown: [], ...over });
    const drives = [d("990 PRO", { media: "nvme", system: true }), d("ST4000DM004"), d("WD Elements", { external: true }), d("Other drives", { media: "unknown" })];
    expect(insideDrives({ drives }).map((x) => x.model)).toEqual(["990 PRO", "ST4000DM004"]);
    // Before the drives are read, the one drive every PC has.
    expect(insideDrives({})).toHaveLength(1);
  });
});

describe("case fans in the 3D view", () => {
  // Scene units are 100 mm. A fan's frame is drawn 0.5 mm proud of its size on each side.
  const u = (v: number) => v / 100;
  const half = (fan: number) => (fan + 0.05) / 2;
  const sizes = Object.entries(cases);

  it("keeps every side fan inside the case, under the top panel", () => {
    for (const [, c] of sizes) {
      const fan = u(c.fans.size), H = u(c.h);
      for (const n of [1, 2, 3]) {
        const ys = sideFanHeights(n, fan, H);
        expect(ys).toHaveLength(n);
        expect(ys[n - 1] + half(fan)).toBeLessThanOrEqual(H - 0.12 + 1e-9);
        expect(ys[0] - half(fan)).toBeGreaterThan(0.05);
        // Stacked, not overlapping.
        for (let i = 1; i < n; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(2 * half(fan));
      }
    }
  });

  it("puts the rear fan beside the motherboard's rear I/O, not through it, and inside the glass", () => {
    // The I/O cover stands 32 mm off the board as board3d.ts draws it.
    const cover = 0.32;
    for (const [id, c] of sizes) {
      const fan = u(c.fans.size), W = u(c.w);
      // The board's surface as the case is drawn (case3d.ts).
      const surf = c.layout === "dual-chamber" ? W / 2 - 0.95 : W / 2 - 0.24;
      const x = rearFanX(surf, W, fan);
      expect(x - half(fan), id).toBeGreaterThanOrEqual(-W / 2 + 0.06 - 1e-9);
      expect(x + half(fan), id).toBeLessThan(surf - cover);
      // The full gap wherever the case is wide enough for it.
      if (W / 2 - 0.06 - 2 * half(fan) >= -surf + IO_CLEARANCE) expect(x + half(fan), id).toBeCloseTo(surf - IO_CLEARANCE, 9);
    }
  });
});
