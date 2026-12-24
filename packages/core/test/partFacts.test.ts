// The parts' facts between the helper, this PC and the account: what stays on the PC, what an older or slower helper
// does to the pages, and what goes up.
import { describe, expect, it, vi } from "vitest";
import { LocalClient, MemoryStore, REPORT_SECTIONS, factsForAsk, fieldsOf, groupForAsk, isTable, shareReport, sheetParts, type FactValue, type HelperLink, type MachineSync, type PartFactsReply, type UnitFacts } from "../src";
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
function setup(partFacts: HelperLink["partFacts"], o: { store?: MemoryStore; reply?: () => object } = {}) {
  let t = T0;
  const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => t }), store = o.store ?? new MemoryStore(), sent: MachineSync[] = [];
  let graphics: string | undefined = "a";
  const link: HelperLink = { hello: () => sim.hello(), inventory: () => sim.inventory(), facts: () => sim.facts(), snapshot: async () => ({ ...(await sim.snapshot()), graphics }), apply: (c) => sim.apply(c), ...(partFacts ? { partFacts } : {}) };
  const cloud = { signedIn: async () => true, sync: async (_id: string, p: MachineSync) => { sent.push(structuredClone(p)); return { identity: {}, ...o.reply?.() }; }, machines: async () => [], account: async () => null } as unknown as CloudClient;
  const client = new LocalClient(link, store, cloud, { tickMs: 1e9, syncEveryMs: 1e9, now: () => t });
  return { client, store, sent, advance: (ms: number) => { t += ms; }, driver: (g: string) => { graphics = g; } };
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
