// The 3D PC draws less when the graphics card can't keep up, more again once it can, and never goes back and forth.
import { describe, expect, it } from "vitest";
import { QualityGovernor, type Quality } from "../src/quality3d";

/** Plays a card against the governor: `cost` is how long a frame takes it at each level, `hz` the screen. */
function play(seconds: number, cost: (level: Quality, at: number) => number, hz = 60) {
  const changes: { at: number; level: Quality }[] = [];
  let at = 0;
  const g = new QualityGovernor((level) => changes.push({ at, level }));
  while (at < seconds) {
    // The screen shows a frame on its next beat after the card is done, as vsync does.
    const beat = 1000 / hz, ms = Math.max(1, Math.ceil(cost(g.level, at) / beat - 0.01)) * beat;
    g.frame(ms);
    at += ms / 1000;
  }
  return { level: g.level, changes };
}

describe("the 3D PC's quality", () => {
  it("stays at its best on a card that keeps up, at any screen's pace", () => {
    for (const hz of [60, 120, 144, 165, 240]) expect(play(120, () => 4, hz)).toEqual({ level: 2, changes: [] });
    expect(play(120, () => 15, 60).changes).toEqual([]);
  });

  it("goes down within a few seconds when frames take too long, and settles where they don't", () => {
    const r = play(20, (l) => [8, 14, 30][l]);
    expect(r.changes[0].at).toBeLessThan(4);
    expect(r.level).toBe(1);
    expect(play(20, (l) => [14, 25, 40][l]).level).toBe(0);
  });

  it("tries the better level again less and less often, so the picture doesn't keep changing", () => {
    const r = play(1200, (l) => [8, 14, 30][l]);
    // Twenty minutes on a card that can't: a try every so often, further and further apart.
    expect(r.changes.length).toBeLessThan(16);
    const tries = r.changes.filter((c) => c.level === 2).map((c) => c.at);
    const apart = tries.slice(1).map((t, i) => t - tries[i]);
    for (let i = 1; i < apart.length; i++) expect(apart[i]).toBeGreaterThanOrEqual(apart[i - 1] * 0.95);
  });

  it("comes back to its best once a game or a render in the background is over", () => {
    const r = play(180, (l, at) => (at < 30 ? [8, 14, 30][l] : 5));
    expect(r.level).toBe(2);
  });

  it("keeps its best look where less of it makes nothing faster, as on a screen set to 30 frames a second", () => {
    const r = play(300, () => 33);
    expect(r.level).toBe(2);
    expect(r.changes.length).toBeLessThanOrEqual(12);
  });

  it("doesn't mind a hitch now and then, or a long stall", () => {
    let n = 0;
    expect(play(120, () => (++n % 20 === 0 ? 60 : n % 301 === 0 ? 2000 : 5)).changes).toEqual([]);
  });
});
