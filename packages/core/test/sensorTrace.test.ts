import { describe, expect, it } from "vitest";
import { TraceKeeper, TRACE_MS, type Sensor } from "../src";
import { DemoClient } from "../src/demo";

const snap = (at: number, value: number | null, id = "a") => ({ at, sensors: [{ id, hw: "gpu", hwName: "Card", type: "temperature", name: "GPU Core", value } as Sensor] });

describe("each sensor's lowest, average, highest and last five minutes", () => {
  it("counts since Rig opened and draws the last five minutes", () => {
    const t = new TraceKeeper();
    for (let i = 0; i < 1000; i++) t.add(snap(1e12 + i * 1000, i < 500 ? 40 : 60));
    const a = t.get("a")!;
    expect([a.min, a.max, a.count]).toEqual([40, 60, 1000]);
    expect(a.avg).toBeCloseTo(50, 1);
    // One a second, all five minutes of them.
    expect(a.points).toHaveLength(300);
    expect(a.points.at(-1)).toEqual({ t: 1e12 + 999 * 1000, v: 60 });
    expect(a.points.at(-1)!.t - a.points[0].t).toBeLessThan(TRACE_MS);
    expect(t.since).toBe(1e12);
  });
  it("weighs a reading by how long it stood, so an hour with Rig hidden isn't outvoted by a minute on screen", () => {
    const t = new TraceKeeper();
    for (let i = 0; i <= 60; i++) t.add(snap(1e12 + i * 60_000, 80));
    for (let i = 1; i <= 60; i++) t.add(snap(1e12 + 3_600_000 + i * 2000, 40));
    expect(t.get("a")!.avg).toBeGreaterThan(78);
    // The hidden hour's sparse readings aren't drawn as if they were the last five minutes.
    expect(t.get("a")!.points.every((p) => p.t > 1e12 + 3_600_000 + 120_000 - TRACE_MS)).toBe(true);
  });
  it("leaves a gap where a sensor gave nothing, and says nothing of one that never did", () => {
    const t = new TraceKeeper();
    t.add(snap(1, 50)); t.add(snap(2001, null)); t.add(snap(4001, 52));
    expect(t.get("a")!.points.map((p) => p.v)).toEqual([50, null, 52]);
    expect(t.get("a")!.count).toBe(2);
    t.add(snap(6001, null, "b"));
    expect(t.get("b")).toBeUndefined();
  });
  it("starts over on Reset, tells whoever listens, and goes on after the clock is set back", () => {
    const t = new TraceKeeper();
    let told = 0;
    const stop = t.subscribe(() => told++);
    t.add(snap(10_000, 90)); t.reset(); t.add(snap(12_000, 50));
    expect(told).toBe(3);
    expect(t.get("a")).toMatchObject({ min: 50, max: 50, avg: 50, count: 1 });
    t.add(snap(1_000, 40));
    expect(t.get("a")).toMatchObject({ min: 40, max: 50, points: [{ t: 1_000, v: 40 }] });
    stop(); t.add(snap(3_000, 40));
    expect(told).toBe(4);
  });
  // Rig used to start every line empty, so a chart took five minutes to fill.
  it("puts the background recorder's last readings in front of Rig's own, in the line alone", () => {
    const t = new TraceKeeper(), now = 1e12;
    t.add(snap(now, 50)); t.add(snap(now + 1000, 52));
    const held = Array.from({ length: 60 }, (_, i) => snap(now - 2000 - (59 - i) * 5000, 90));
    let told = 0;
    t.subscribe(() => told++);
    t.before(held);
    const a = t.get("a")!;
    expect(told).toBe(1);
    expect(a).toMatchObject({ min: 50, max: 52, count: 2 });
    expect(a.avg).toBeCloseTo(51, 5);
    expect(t.since).toBe(now);
    // Real readings at their own times, five seconds apart, with nothing made up between them. One too close to Rig's own is left out.
    expect(a.points.slice(-4)).toEqual([{ t: now - 12_000, v: 90 }, { t: now - 7_000, v: 90 }, { t: now, v: 50 }, { t: now + 1000, v: 52 }]);
    expect(a.points.length).toBeGreaterThan(58);
    // It goes on from there, and stays bounded.
    for (let i = 2; i < 400; i++) t.add(snap(now + i * 1000, 55));
    expect(t.get("a")!.points).toHaveLength(300);
  });
  it("takes the earlier readings before its own first one too, and shows none of a sensor it never read", () => {
    const t = new TraceKeeper();
    t.before([snap(1e12, 40), { at: 1e12 + 5000, sensors: [...snap(0, 41).sensors, ...snap(0, 3, "gone").sensors] }]);
    expect([t.since, t.get("a"), t.get("gone")]).toEqual([null, undefined, undefined]);
    t.add(snap(1e12 + 9000, 42));
    expect(t.get("a")).toMatchObject({ min: 42, max: 42, count: 1, points: [{ v: 40 }, { v: 41 }, { v: 42 }] });
    expect(t.get("gone")).toBeUndefined();
  });
  it("breaks the line where nothing was read for a while, and fills that in when the recorder knows", () => {
    const t = new TraceKeeper(), now = 1e12;
    t.add(snap(now, 50)); t.add(snap(now + 60_000, 60)); t.add(snap(now + 61_000, 61));
    expect(t.get("a")!.points.map((p) => p.v)).toEqual([50, null, 60, 61]);
    t.before(Array.from({ length: 11 }, (_, i) => snap(now + 5000 + i * 5000, 55)));
    expect(t.get("a")!.points.map((p) => p.v)).toEqual([50, ...Array(11).fill(55), 60, 61]);
  });
  it("brings nothing back from before a Reset", () => {
    const t = new TraceKeeper();
    t.add(snap(1e12, 50)); t.reset();
    t.before([snap(1e12 - 5000, 90)]);
    t.add(snap(1e12 + 1000, 51));
    expect(t.get("a")!.points).toEqual([{ t: 1e12 + 1000, v: 51 }]);
  });
  it("gives a page that asks twice between two readings the same line", () => {
    const t = new TraceKeeper();
    t.add(snap(1000, 50));
    expect(t.get("a")).toBe(t.get("a"));
    const was = t.get("a");
    t.add(snap(2000, 51));
    expect(t.get("a")).not.toBe(was);
  });
  it("is there in the demo from the first look, for every sensor on the page", async () => {
    const demo = new DemoClient();
    const [pc] = await demo.machines();
    const traces = demo.traces(pc.id)!;
    expect(demo.traces(pc.id)).toBe(traces);
    for (const r of pc.readings!) expect(traces.get(r.id), r.name).toMatchObject({ min: expect.any(Number), avg: expect.any(Number), max: expect.any(Number) });
    expect(traces.get(pc.readings![0].id)!.points.length).toBeGreaterThan(290);
    expect(demo.traces("someone-elses")).toBeNull();
  });
});
