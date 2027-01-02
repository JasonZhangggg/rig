// The 3D view's own movement: even on any screen, gentle at both ends, and no further than its range.
import { afterEach, describe, expect, it, vi } from "vitest";
import { FrameClock, IDLE_MS, Ramp, Sway, watchUse } from "../src/pace3d";

afterEach(() => vi.restoreAllMocks());

describe("the sway", () => {
  it("is the same turn at any frame rate", () => {
    const at = [60, 120, 144, 165].map((fps) => { const s = new Sway(); let a = 0; for (let i = 0; i < fps * 5; i++) a += s.step(1 / fps, 0.32, 1); return a; });
    for (const a of at) expect(a).toBeCloseTo(at[0], 3);
    expect(at[0]).toBeCloseTo(Math.sin(0.35 * 5) * 0.32, 3);
  });

  it("never turns past its range, even when that changes on the way", () => {
    const s = new Sway();
    let a = 0, most = 0, last = 0, jump = 0;
    for (let i = 0; i < 60 * 60; i++) {
      const by = s.step(1 / 60, i < 1800 ? 0.32 : 0.1, 1);
      a += by; if (i > 2400) most = Math.max(most, Math.abs(a));
      jump = Math.max(jump, Math.abs(by - last)); last = by;
    }
    expect(most).toBeLessThan(0.1001);
    expect(jump).toBeLessThan(0.02);
  });
});

describe("a start and a stop", () => {
  it("has no jump in speed, also when it turns round halfway", () => {
    const r = new Ramp(0.9), v = [0];
    for (const [on, n] of [[true, 30], [false, 15], [true, 80], [false, 80]] as const) for (let i = 0; i < n; i++) { r.step(on, 1 / 60); v.push(r.v); }
    for (let i = 1; i < v.length; i++) expect(Math.abs(v[i] - v[i - 1])).toBeLessThan(0.03);
    expect(Math.max(...v)).toBe(1);
    expect(r.v).toBe(0);
  });
});

describe("the frames' clock", () => {
  it("goes by the screen's time, and a long hitch moves things on by one short step", () => {
    const c = new FrameClock();
    c.step(1000);
    expect(c.step(1006.94)).toBeCloseTo(0.00694, 6);
    expect(c.step(3000)).toBe(0.05);
    expect(c.gap).toBeCloseTo(1993.06, 1);
    c.pause();
    expect(c.step(90_000)).toBeLessThan(0.02);
  });
});

describe("whether someone is there", () => {
  it("says so until the window goes behind another or nobody has touched it for two minutes", () => {
    let now = 1000, woken = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const use = watchUse(() => woken++);
    expect(use.awake()).toBe(true);
    window.dispatchEvent(new Event("blur"));
    expect(use.awake()).toBe(false);
    window.dispatchEvent(new Event("focus"));
    expect(use.awake()).toBe(true);
    expect(woken).toBe(1);
    now += IDLE_MS + 1;
    expect(use.awake()).toBe(false);
    window.dispatchEvent(new Event("pointermove"));
    expect(use.awake()).toBe(true);
    expect(woken).toBe(2);
    use.dispose();
  });
});
