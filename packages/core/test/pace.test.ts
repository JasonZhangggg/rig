// Readings every second, whatever else Rig is reading, and a line that's there when a chart opens.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HistoryWindow, LocalClient, MemoryStore, readAside, CardVoltKeeper, type HelperLink, type RecorderLink, type Sensor, type Snapshot } from "../src";
import { fixtures, SimulatedLink } from "../src/demo";

const wait = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

describe("a reading every second", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-17T20:00:00")); });
  afterEach(() => { vi.useRealTimers(); });
  const make = (over: Partial<HelperLink> = {}, recorder?: RecorderLink, log?: (line: string) => void) => {
    const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts);
    const link: HelperLink = { hello: () => sim.hello(), inventory: () => sim.inventory(), facts: () => sim.facts(), snapshot: () => sim.snapshot(), apply: (c) => sim.apply(c), ...over };
    return { sim, client: new LocalClient(link, new MemoryStore(), null, { ...(recorder ? { recorder } : {}), ...(log ? { log: (_, m) => log(m) } : {}) }) };
  };

  it("reads the sensors each second while Rig shows", async () => {
    const at: number[] = [];
    const { client, sim } = make({ snapshot: () => { at.push(Date.now()); return sim.snapshot(); } });
    await client.start();
    const from = at.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(at.length - from).toBe(10);
    client.stop();
  });

  // The settings were read first, every half minute, and the reading behind them waited.
  it("keeps reading while the settings and parts take their time", async () => {
    let reads = 0, slow = false;
    const { client, sim } = make({
      snapshot: () => { reads++; return sim.snapshot(); },
      facts: async () => { if (slow) await wait(5000); return sim.facts(); },
      inventory: async () => { if (slow) await wait(5000); return sim.inventory(); },
    });
    await client.start();
    slow = true;
    await vi.advanceTimersByTimeAsync(30_000);
    reads = 0;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(reads).toBe(20);
    client.stop();
  });

  // A reading that took 1.2 seconds used to cost the next beat too, so they came two beats apart.
  it("goes on right after a reading that was late, one at a time", async () => {
    let now = 0, most = 0, reads = 0, slow = false;
    const { client, sim } = make({ snapshot: async () => { most = Math.max(most, ++now); reads++; if (slow) await wait(1200); now--; return sim.snapshot(); } });
    await client.start();
    slow = true;
    reads = 0;
    await vi.advanceTimersByTimeAsync(12_100);
    expect(reads).toBeGreaterThanOrEqual(9);
    expect(most).toBe(1);
    slow = false;
    await vi.advanceTimersByTimeAsync(2000);
    // Beats that were missed don't pile up.
    reads = 0;
    await vi.advanceTimersByTimeAsync(5000);
    expect(reads).toBe(5);
    client.stop();
  });

  const lines = (now: number) => {
    const list = (sensors: Snapshot["sensors"]) => sensors.filter((s) => s.type === "temperature" || s.type === "load").map((s) => [s.id, s.hw, s.hwName, s.type, s.name]);
    return async (sim: SimulatedLink) => { const l = list((await sim.snapshot()).sensors); return [{ k: "sensors", t: now, list: l }, ...Array.from({ length: 58 }, (_, i) => ({ k: "s", t: now - (57 - i) * 5000, d: 1, v: l.map((x) => (x[3] === "temperature" ? 44 : 12)) }))]; };
  };

  it("has the last five minutes from the background recorder seconds after it starts, before its log is read", async () => {
    let answer: unknown[] | undefined;
    let asked = 0;
    const recorder: RecorderLink = {
      status: async () => ({ supported: true, service: "running" }), set: async () => {},
      // A week's log, which takes a while.
      read: async () => { await wait(60_000); return { records: [], cursor: null, more: false }; },
      recent: async (ask) => { if (ask) { asked++; const now = Date.now(); setTimeout(() => void lines(now)(sim).then((l) => { answer = l; }), 4000); return {}; } return { lines: answer }; },
    };
    const { client, sim } = make({}, recorder);
    await client.start();
    const cpu = client.view().readings!.find((r) => r.type === "temperature" && r.part === "cpu")!;
    expect(client.traces(client.id)!.get(cpu.id)!.points).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(6000);
    const t = client.traces(client.id)!.get(cpu.id)!;
    expect(asked).toBe(1);
    expect(t.points.length).toBeGreaterThan(60);
    expect(t.points.at(-1)!.t - t.points[0].t).toBeGreaterThan(4.5 * 60_000);
    expect(t.points[0].v).toBe(44);
    // What the sensor has been since Rig opened is Rig's own.
    expect(t.count).toBeLessThan(10);
    // A clock isn't in the recorder's log, so its line starts with Rig.
    const clock = client.view().readings!.find((r) => r.type === "clock" && r.part === "cpu")!;
    expect(client.traces(client.id)!.get(clock.id)!.points.length).toBeLessThan(10);
    client.stop();
  });

  it("starts the lines with its own first reading where there's no recorder", async () => {
    const recorder: RecorderLink = { status: async () => ({ supported: false }), set: async () => {}, read: async () => ({ records: [], cursor: null, more: false }), recent: async () => null };
    const { client } = make({}, recorder);
    await client.start();
    await vi.advanceTimersByTimeAsync(5000);
    expect(client.traces(client.id)!.get(client.view().readings![0].id)!.points.length).toBeLessThanOrEqual(6);
    client.stop();
  });

  it("writes how far apart readings come and what they cost in the log, once in a long while", async () => {
    const said: string[] = [];
    const { client } = make({ cost: async () => ({ snapshots: 118, ms: 61.2, worstMs: 140, corePercent: 1.9, parts: [{ name: "Nuvoton NCT6797D", ms: 48, cpuMs: 47.1, everyMs: 1900 }] }) }, undefined, (l) => said.push(l));
    await client.start();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(said.filter((l) => l.includes("of one core"))).toEqual(["sensors: a reading every 1.00 s while Rig shows, 1.0 s at most; 118 snapshots of 61.2 ms, 140 ms at most, 1.9% of one core; slowest: Nuvoton NCT6797D 48 ms (47.1 of work) every 1.9 s"]);
    client.stop();
  });
});

describe("a slow read, aside", () => {
  it("lets other calls through while it runs, and gives its answer or its error", async () => {
    const calls: string[] = [];
    let left = 3;
    const call = async (method: string, params: unknown) => {
      calls.push(method);
      if (method === "aside.start") { expect(params).toEqual({ method: "events", params: { sinceMs: 5 } }); return { job: 7 }; }
      expect(params).toEqual({ job: 7 });
      return --left ? { done: false } : { done: true, result: ["a"] };
    };
    expect(await readAside(call, "events", { sinceMs: 5 })).toEqual(["a"]);
    expect(calls).toEqual(["aside.start", "aside.state", "aside.state", "aside.state"]);
    await expect(readAside(async (m) => { if (m === "aside.start") return { job: 1 }; throw new Error("Windows wouldn't let Rig read its event log."); }, "events", null)).rejects.toThrow("Windows wouldn't");
  });
  it("gives up on one that never ends", async () => {
    let t = 0;
    await expect(readAside(async (m) => (m === "aside.start" ? { job: 1 } : { done: false }), "events", null, () => (t += 40_000))).rejects.toThrow("didn't answer in time");
  });
});

describe("what counted readings counts time", () => {
  const load = (at: number, v: number) => ({ at, elevated: true, sensors: [{ id: "l", hw: "cpu", hwName: "CPU", type: "load", name: "CPU Total", value: v }] }) as Snapshot;
  it("averages a window by how long each reading stood", () => {
    const w = new HistoryWindow(0);
    // Nine minutes hidden behind a game at 80%, a reading a minute, then a minute on screen at 20%, one a second.
    for (let i = 0; i <= 9; i++) w.add(load(i * 60_000, 80));
    for (let i = 1; i <= 60; i++) w.add(load(540_000 + i * 1000, 20));
    expect(w.point().cpuLoad).toBe(75);
  });
  it("calls a clock held once the card kept it for two seconds, however often it's read", () => {
    const card = (at: number, mhz: number) => ({ at, sensors: ([["voltage", "GPU Core Voltage", 0.95], ["clock", "GPU Core", mhz], ["load", "GPU Core", 98]] as const).map(([type, name, value]) => ({ id: `/gpu-nvidia/0/${type}/0`, hw: "gpu", hwName: "NVIDIA GeForce RTX 3070", type, name, value }) as Sensor) });
    const passed = new CardVoltKeeper();
    // A second at 1995 on its way down isn't a clock it holds.
    for (const [i, mhz] of [1995, 1995, 1900, 1900, 1905, 1905].entries()) passed.add(card(1e12 + i * 1000, mhz));
    expect(passed.cards[0].steps[0].top).toBe(1900);
  });
});
