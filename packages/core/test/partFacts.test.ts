// The parts' facts between the helper, this PC and the account: what stays on the PC, what an older or slower helper
// does to the pages, and what goes up.
import { describe, expect, it, vi } from "vitest";
import { ApiError, LocalClient, MemoryStore, REPORT_SECTIONS, SYNC_SEND_ALL, factsForAsk, fieldsOf, groupForAsk, isTable, shareReport, sheetParts, type FactValue, type HelperLink, type MachineSync, type PartFactsReply, type UnitFacts } from "../src";
import { SimulatedLink, fixtures } from "../src/demo";
import { demoUnits } from "../src/demo/units";
import type { CloudClient } from "../src/cloud";

const everyone = (["atlas", "pebble", "comet", "forge"] as const).flatMap(demoUnits);
const NEVER = "NEVER-LEAVES";

/** Every fact that stays on the PC holds a word that must not be found anywhere else, and so do the ids Windows makes from a serial number. */
function marked(units: UnitFacts[]): { units: UnitFacts[]; count: number } {
  let n = 0;
  const as = (v: unknown, mark: string): FactValue => (isTable(v) ? { cols: v.cols, rows: [[mark, ...v.cols.slice(1).map(() => mark)]] } : Array.isArray(v) ? [mark] : mark);
  return {
    units: units.map((u) => ({
      ...u, id: /[\\{]/.test(u.id) ? `${u.id}${NEVER}-id-${n++}` : u.id,
      facts: { ...u.facts, ...Object.fromEntries(fieldsOf(u.part).groups.flatMap((g) => g.fields).filter((f) => f.here === "serial").map((f) => [f.id, as(u.facts[f.id], `${NEVER}-${f.id}-${n++}`)])) },
    })),
    count: n,
  };
}

const T0 = new Date("2026-12-24T12:00:00").getTime();
function setup(partFacts: HelperLink["partFacts"], o: { store?: MemoryStore; reply?: () => object; signedIn?: boolean } = {}) {
  let t = T0;
  const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => t }), store = o.store ?? new MemoryStore(), sent: MachineSync[] = [];
  let graphics: string | undefined = "a", signedIn = o.signedIn ?? true;
  const link: HelperLink = { hello: () => sim.hello(), inventory: () => sim.inventory(), facts: () => sim.facts(), snapshot: async () => ({ ...(await sim.snapshot()), graphics }), apply: (c) => sim.apply(c), ...(partFacts ? { partFacts } : {}) };
  const cloud = { signedIn: async () => signedIn, sync: async (_id: string, p: MachineSync) => { sent.push(structuredClone(p)); return { identity: {}, ...o.reply?.() }; }, machines: async () => [], account: async () => null } as unknown as CloudClient;
  const client = new LocalClient(link, store, cloud, { tickMs: 1e9, syncEveryMs: 1e9, now: () => t });
  return { client, store, sent, advance: (ms: number) => { t += ms; }, driver: (g: string) => { graphics = g; }, signIn: () => { signedIn = true; } };
}
const whole = (units: UnitFacts[], reading = false): PartFactsReply => ({ reading, at: T0, units });

describe("what stays on the PC", () => {
  const { units, count } = marked(everyone);

  it("covers every part, and every kind of private fact", () => {
    expect(count).toBeGreaterThan(80);
    expect(new Set(units.map((u) => u.part)).size).toBe(sheetParts.length);
  });
  it("is in no upload: no serial number, address, network, user or PC name, nor an id Windows makes from one", async () => {
    const { client, sent } = setup(async () => whole(units));
    await client.start();
    await client.sync();
    await vi.waitFor(async () => { await client.sync(); expect(sent.at(-1)!.view.units?.length).toBe(units.length); });
    client.stop();
    const up = JSON.stringify(sent);
    expect(up.match(new RegExp(`${NEVER}[^"]*`, "g")) ?? []).toEqual([]);
    // The website still tells the units apart.
    const got = sent.at(-1)!.view.units!;
    expect(new Set(got.map((u) => `${u.part} ${u.id}`)).size).toBe(new Set(units.map((u) => `${u.part} ${u.id}`)).size);
  });
  it("is in nothing Ask gets, the deep groups included", () => {
    const all = [factsForAsk(units), ...sheetParts.flatMap((p) => fieldsOf(p).groups.map((g) => groupForAsk(units, p, g.title)))];
    expect(JSON.stringify(all).match(new RegExp(`${NEVER}[^"]*`, "g")) ?? []).toEqual([]);
  });
  it("is in no shared report", async () => {
    const { client } = setup(async () => whole(units));
    await client.start();
    await vi.waitFor(async () => expect((await client.machines())[0].units?.length).toBe(units.length));
    const report = shareReport({ pc: (await client.machines())[0], events: [], changes: [], now: T0 }, REPORT_SECTIONS.map((s) => s.id));
    client.stop();
    expect(report.markdown).not.toContain(NEVER);
  });
  it("counts a screen's raw EDID, which has its serial number in it", () => {
    const f = fieldsOf("display").groups.flatMap((g) => g.fields).find((x) => x.id === "display.raw");
    expect(f?.here).toBe("serial");
  });
});

describe("reading the parts' facts", () => {
  const atlas = demoUnits("atlas"), gpu = atlas.filter((u) => u.part === "gpu");
  const parts = async (c: LocalClient) => new Set((await c.machines())[0].units?.map((u) => u.part));
  /** Runs `work` with the waits between two asks skipped. */
  async function quick(work: (wait: () => Promise<void>) => Promise<void>) {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try { await work(async () => { await vi.advanceTimersByTimeAsync(1600); }); } finally { vi.useRealTimers(); }
  }

  it("keeps every part's facts on their pages while a new helper reads them one part at a time", () => quick(async (wait) => {
    const store = new MemoryStore();
    await store.set("partFacts", whole(atlas));
    const answers = [whole([], true), whole(gpu.map((u) => ({ ...u, name: "Newer" })), true), whole(atlas.filter((u) => u.part !== "audio"))];
    let n = 0;
    const { client } = setup(async () => answers[Math.min(n++, 2)], { store });
    await client.start();
    const had = new Set(atlas.map((u) => u.part));
    expect(await parts(client)).toEqual(had);
    await wait();
    expect(n).toBe(2);
    expect(await parts(client)).toEqual(had);
    expect((await client.machines())[0].units?.filter((u) => u.part === "gpu").map((u) => u.name)).toEqual(["Newer"]);
    // Once it's done, a part that's gone is gone.
    await wait();
    expect(await parts(client)).toEqual(new Set([...had].filter((p) => p !== "audio")));
    client.stop();
  }));

  it("asks again soon after a call that failed, but an older helper only twice a day", () => quick(async () => {
    const run = async (error: string) => {
      let asked = 0;
      const { client, advance } = setup(async () => { asked++; throw new Error(error); });
      await client.start();
      for (let i = 0; i < 60; i++) { advance(60_000); await client.tick(); await vi.advanceTimersByTimeAsync(0); }
      client.stop();
      return asked;
    };
    expect(await run('Rig\'s helper doesn\'t know "partFacts".')).toBe(1);
    const failed = await run("Rig's helper didn't answer in time.");
    expect(failed).toBeGreaterThan(5);
    expect(failed).toBeLessThan(20);
  }));

  it("reads afresh when a graphics driver changes during a read, once that one is done", () => quick(async (wait) => {
    const asks: boolean[] = [];
    let reading = true;
    const { client, driver } = setup(async (again) => { asks.push(again); return whole(atlas, reading); });
    await client.start();
    driver("b");
    await client.tick();
    expect(asks).toEqual([false]);
    reading = false;
    await wait();
    await wait();
    expect(asks).toEqual([false, false, true]);
    client.stop();
  }));

  it("reads afresh twice a day", () => quick(async () => {
    const asks: boolean[] = [];
    const { client, advance } = setup(async (again) => { asks.push(again); return whole(atlas); });
    await client.start();
    advance(11 * 3600_000); await client.tick();
    expect(asks).toEqual([false]);
    advance(2 * 3600_000); await client.tick();
    expect(asks).toEqual([false, true]);
    client.stop();
  }));
});

describe("sending the parts' facts up", () => {
  const start = async (reply?: () => object) => {
    let units = demoUnits("atlas");
    const kit = setup(async () => whole(units), { reply, signedIn: false });
    await kit.client.start();
    await vi.waitFor(async () => expect((await kit.client.machines())[0].units).toBeTruthy());
    kit.signIn();
    return { ...kit, change: (u: UnitFacts[]) => { units = u; } };
  };

  it("leaves them out while they're the same, once the server says it keeps them", async () => {
    const { client, sent, advance, change } = await start(() => ({ keepsUnits: true }));
    await client.sync();
    await client.sync();
    expect(sent.map((s) => !!s.view.units)).toEqual([true, false]);
    // Most of an upload was facts that hadn't moved.
    expect(JSON.stringify(sent[0].view).length - JSON.stringify(sent[1].view).length).toBeGreaterThan(30_000);
    expect(sent[1].view.unitsId).toBe(sent[0].view.unitsId);
    change(demoUnits("atlas").map((u) => ({ ...u, name: `${u.name} 2` })));
    advance(13 * 3600_000);
    await client.tick();
    await vi.waitFor(async () => expect((await client.machines())[0].units![0].name).toMatch(/ 2$/));
    await client.sync();
    expect(sent.at(-1)!.view.units?.[0].name).toMatch(/ 2$/);
    expect(sent.at(-1)!.view.unitsId).not.toBe(sent[0].view.unitsId);
    client.stop();
  });

  it("sends them every time to a server from before it kept them", async () => {
    const { client, sent } = await start();
    for (let i = 0; i < 3; i++) await client.sync();
    client.stop();
    expect(sent.map((s) => !!s.view.units)).toEqual([true, true, true]);
  });

  it("sends them again to an account that hasn't got them, and after an upload that failed", async () => {
    let fail: number | null = null;
    const { client, sent } = await start(() => { if (fail && !sent.at(-1)!.view.units) throw new ApiError(fail, "No."); return { keepsUnits: true }; });
    await client.sync();
    fail = SYNC_SEND_ALL;
    await client.sync();
    expect(sent.map((s) => !!s.view.units)).toEqual([true, false, true]);
    fail = 500;
    await client.sync();
    await client.sync();
    client.stop();
    expect(sent.slice(3).map((s) => !!s.view.units)).toEqual([false, true]);
  });
});
