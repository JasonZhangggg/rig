import { describe, expect, it } from "vitest";
import { CardVoltKeeper, cleanCardVolts, heldBy, LocalClient, MemoryStore, toLearn, voltsOf, voltTry, type Sensor, type Snapshot } from "../src";
import { fixtures, SimulatedLink } from "../src/demo";
import type { CloudClient } from "../src/cloud";

const CARD = "NVIDIA GeForce RTX 3070", T0 = Date.parse("2026-12-24T18:00:00Z");
/** One reading of the card. The voltages and clocks are made up, in the shape NVIDIA's driver gives. */
function card(volts: number, mhz: number, more: { load?: number; held?: string; name?: string; at?: string } = {}): Sensor[] {
  const { load = 97, held = "Power limit", name = CARD, at = "/gpu-nvidia/0" } = more;
  const s = (type: Sensor["type"], n: string, value: number, text?: string): Sensor => ({ id: `${at}/${type}/0`, hw: "gpu", hwName: name, type, name: n, value, ...(text ? { text } : {}) });
  return [s("clock", "GPU Core", mhz), s("voltage", "GPU Core Voltage", volts), s("load", "GPU Core", load), s("state", "PerfCap Reason", 1, held)];
}
/** Readings every `every` ms, going round a list. */
function play(k: CardVoltKeeper, rounds: Sensor[][], minutes: number, every = 10_000, from = T0): number {
  let t = from;
  for (let i = 0; t < from + minutes * 60_000; i++, t += every) k.add({ at: t, sensors: rounds[i % rounds.length] });
  return t;
}
// Two readings at each step, so each is held: 975 mV most of the time.
const game = [card(0.975, 1905), card(0.975, 1905), card(0.975, 1905), card(0.95, 1860), card(0.95, 1860), card(1, 1935, { held: "Reliability voltage" }), card(1, 1935, { held: "Reliability voltage" })];

describe("what a graphics card runs at while it works", () => {
  it("asks for 20 minutes of play, then gives this card's own place to start", () => {
    const k = new CardVoltKeeper();
    const t = play(k, game, 8);
    expect(voltTry(voltsOf(k.cards, CARD))).toBeNull();
    expect(toLearn(voltsOf(k.cards, CARD))).toBe(13);
    play(k, game, 13, 10_000, t);
    expect(voltTry(voltsOf(k.cards, CARD))).toEqual({ mhz: 1905, mv: 975, to: 950, now: 1860 });
    expect(heldBy(voltsOf(k.cards, CARD))?.why).toBe("Power limit");
  });

  it("learns just as well from the slow readings while a game covers Rig's window", () => {
    const k = new CardVoltKeeper();
    play(k, game, 22, 60_000);
    expect(voltTry(k.cards[0])).toMatchObject({ mhz: 1905, mv: 975, to: 950 });
  });

  it("counts only real work: not rest, not a card slowed by heat, not the graphics inside the processor", () => {
    const k = new CardVoltKeeper();
    play(k, [card(0.7, 1200, { load: 20 }), card(0.8, 1400, { held: "Temperature limit" }), card(0.8, 1300, { held: "Idle" }), card(0.9, 1100, { name: "Intel(R) UHD Graphics 630", at: "/gpu-intel-integrated/0" })], 60);
    expect(k.cards).toEqual([]);
  });

  it("follows an undervolt that's put in later, and goes on from there", () => {
    const k = new CardVoltKeeper();
    const t = play(k, game, 60);
    play(k, [card(0.95, 1905), card(0.95, 1905), card(0.9375, 1890)], 40, 10_000, t);
    expect(voltTry(k.cards[0])).toMatchObject({ mhz: 1905, mv: 950, to: 925 });
  });

  it("keeps two cards apart", () => {
    const k = new CardVoltKeeper();
    play(k, [[...card(0.975, 1905), ...card(1.05, 2500, { name: "AMD Radeon RX 6700 XT", at: "/gpu-amd/1" })]], 21);
    expect(voltTry(voltsOf(k.cards, "AMD Radeon RX 6700 XT"))).toMatchObject({ mhz: 2500, mv: 1050 });
    expect(voltTry(voltsOf(k.cards, CARD))).toMatchObject({ mhz: 1905, mv: 975 });
  });

  it("stays a few KB however long it runs, and reads back what it wrote", () => {
    const k = new CardVoltKeeper();
    let t = T0;
    for (let i = 0; i < 40; i++) t = play(k, Array.from({ length: 80 }, (_, n) => card(0.65 + n * 0.0125, 1200 + n * 12)), 60, 30_000, t);
    const kept = JSON.stringify(k.cards);
    expect(kept.length).toBeLessThan(8000);
    expect(cleanCardVolts(JSON.parse(kept))).toEqual(k.cards);
    expect(cleanCardVolts([null, { card: 3 }, "x"])).toEqual([]);
    expect(cleanCardVolts(undefined)).toEqual([]);
  });
});

describe("the voltage table on the PC", () => {
  it("is still there after Rig is opened again, and never goes to the account", async () => {
    const { inv, facts } = fixtures.atlas, store = new MemoryStore();
    let t = T0, i = 0;
    const link = () => {
      const l = new SimulatedLink(inv, facts, { now: () => t }), read = l.snapshot.bind(l);
      l.snapshot = async (): Promise<Snapshot> => { const s = await read(); return { ...s, at: t, sensors: [...s.sensors.filter((x) => x.hw !== "gpu"), ...game[i++ % game.length]] }; };
      return l;
    };
    const uploads: string[] = [];
    const cloud = { signedIn: async () => true, account: async () => null, machines: async () => [], sync: async (_id: string, p: unknown) => { uploads.push(JSON.stringify(p)); return { identity: {} }; } } as unknown as CloudClient;
    const open = async (minutes: number) => {
      const c = new LocalClient(link(), store, cloud, { tickMs: 1e9, syncEveryMs: 1e9, now: () => t });
      await c.start();
      for (let n = 0; n < minutes * 6; n++) { t += 10_000; await c.tick(); }
      await c.sync().catch(() => {});
      const table = c.cardVolts(c.id);
      c.stop();
      return table;
    };
    expect(toLearn(voltsOf((await open(12))!, CARD))).toBeGreaterThan(0);
    t += 3600_000;
    expect(voltTry(voltsOf((await open(16))!, CARD))).toMatchObject({ mv: 975, to: 950 });
    expect(uploads.length).toBeGreaterThan(0);
    expect(uploads.join()).not.toContain('"mv"');
  });
});
