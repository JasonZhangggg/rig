import { describe, expect, it } from "vitest";
import { buildVisual, visualText, type Inventory, type PC, type TableVisual, type VisualData } from "../../src";
import { pcData } from "./pc";

type Over = { view?: Partial<PC>; inv?: Partial<Inventory> };
async function data({ view, inv }: Over = {}): Promise<VisualData> {
  const d = await pcData();
  return { ...d, view: { ...d.view, ...view }, inventory: { ...d.inventory!, ...inv } };
}
async function shown(of: string, over?: Over) {
  const b = await buildVisual({ what: "table", of }, await data(over));
  if ("none" in b) throw new Error(b.none);
  return { v: b.visual as TableVisual, says: b.says };
}
const why = async (of: string | undefined, over?: Over) => { const b = await buildVisual({ what: "table", of }, await data(over)); return "none" in b ? [b.none, b.hint].join("\n") : "drew something"; };
const LISTS = ["drives", "memory", "screens", "fans", "temps", "drivers"];

describe("every list", () => {
  it.each(LISTS)("%s has two to four columns, a cell in each, and no more than twelve rows", async (of) => {
    const { v } = await shown(of);
    expect(v.head.length).toBeGreaterThan(1);
    expect(v.head.length).toBeLessThan(5);
    expect(v.rows.length).toBeLessThan(13);
    for (const r of v.rows) expect(r).toHaveLength(v.head.length);
  });

  it("never holds the computer's name or id", async () => {
    const d = await data(), said = (await Promise.all(LISTS.map(async (of) => JSON.stringify(await buildVisual({ what: "table", of }, d))))).join("\n");
    for (const secret of [d.inventory!.machine.hostname, d.inventory!.machine.id]) expect(said).not.toContain(secret);
  });

  it("names the lists there are for one that isn't", async () => {
    expect(await why("passwords")).toBe("Rig has no list like that.\nof must be one of: drives, memory, screens, fans, temps, drivers.");
    expect(await why("constructor")).toMatch(/no list like that/);
    expect(await why(undefined)).toMatch(/no list like that/);
  });

  it("says plainly what Rig couldn't read", async () => {
    expect(await why("drives", { view: { drives: [] } })).toMatch(/hasn't read this PC's drives/);
    expect(await why("memory", { inv: { memory: { totalMb: 0, modules: [] } } })).toMatch(/didn't tell Rig which memory/);
    expect(await why("screens", { inv: { displays: [] } })).toMatch(/They may be off or unplugged/);
    expect(await why("fans", { view: { kind: "laptop", fans: [] } })).toMatch(/This laptop doesn't tell Rig how fast any fan turns/);
    expect(await why("temps", { view: { parts: {}, drives: [], readings: [] } })).toMatch(/no temperatures/);
    expect(await why("drivers", { view: { parts: {}, graphics: [] } })).toMatch(/any driver versions/);
  });
});

describe("drives", () => {
  it("leads with the one that needs a look, and leaves a new drive's space unsaid", async () => {
    const d = await data(), [c, other] = d.view.drives!;
    const { v } = await shown("drives", { view: { drives: [c, { ...other, health: { sev: "warn", text: "Wearing out" } }, { ...other, model: "New SSD", volumes: [], fills: [], freeGb: undefined, blank: { disk: 3, serial: "S5GXNX0T", bytes: 1, style: "raw" } }] } });
    expect(v.lead).toBe(1);
    expect(v.rows[2]).toEqual(["New SSD", "", "Not set up", "Healthy"]);
    expect(JSON.stringify(v)).not.toContain("S5GXNX0T");
  });

  it("keeps the one that needs a look when there are more than twelve", async () => {
    const [c] = (await data()).view.drives!;
    const { v } = await shown("drives", { view: { drives: [...Array.from({ length: 14 }, () => c), { ...c, model: "Failing one", health: { sev: "bad" as const, text: "May be failing" } }] } });
    expect(v.rows[v.lead!][0]).toBe("Failing one");
    expect(v.rows).toHaveLength(12);
    expect(v.note).toBe("3 more left out.");
  });
});

it("gives every stick the speed they all run at, the slowest the board claims", async () => {
  const stick = (slot: string, speedMhz: number) => ({ capacityMb: 16384, slot, speedMhz });
  const { v } = await shown("memory", { inv: { memory: { totalMb: 32768, slotsTotal: 2, modules: [stick("DIMM_A2", 6000), stick("DIMM_B2", 5200)] } } });
  expect(v.rows.map((r) => r[3])).toEqual(["5200 MT/s", "5200 MT/s"]);
});

it("lists memory by slot, and memory on the board as one amount", async () => {
  const { v } = await shown("memory");
  expect(v).toMatchObject({ sub: "2 of 4 slots used", rows: [["A2", "Corsair CMK32GX5M2B6000C30", "16 GB", "6000 MT/s"], ["B2", "Corsair CMK32GX5M2B6000C30", "16 GB", "6000 MT/s"]] });
  const chip = { capacityMb: 2048, speedMhz: 7467, smbiosType: 35 };
  expect((await shown("memory", { inv: { memory: { totalMb: 16384, modules: Array.from({ length: 8 }, () => chip) } } })).v.rows).toEqual([["Built into the board", "16 GB", "7467 MT/s"]]);
  // A board that calls every slot the same names none of them.
  const same = { capacityMb: 8192, slot: "DIMM 0" };
  expect((await shown("memory", { inv: { memory: { totalMb: 16384, slotsTotal: 2, modules: [same, same] } } })).v.rows).toEqual([["Stick 1", "Not reported", "8 GB", ""], ["Stick 2", "Not reported", "8 GB", ""]]);
});

it("leads with the screen that runs slower than it can", async () => {
  const { v } = await shown("screens");
  expect(v.rows[v.lead!]).toEqual(["LG 27GP850", "2560 × 1440", "60 Hz", "165 Hz"]);
  const fast = (await data()).inventory!.displays.map((s) => ({ ...s, refreshHz: s.maxRefreshHz }));
  expect((await shown("screens", { inv: { displays: fast } })).v.lead).toBeUndefined();
});

it("says a fan has stopped, which isn't the same as no reading", async () => {
  expect((await shown("fans", { view: { fans: [{ label: "Fan 1", rpm: 0, max: 900 }, { label: "Graphics", rpm: 1200, max: 1500, card: true }] } })).v.rows).toEqual([["Fan 1", "Stopped", "900 rpm"], ["Graphics card", "1,200 rpm", "1,500 rpm"]]);
});

describe("temperatures", () => {
  const part = (name: string, temp: number | undefined, over = {}) => ({ name, type: "", modelSource: "generic" as const, specs: [], manual: [], ...(temp != null ? { temp, tempMax: temp + 5 } : {}), ...over });

  it("leads with the part nearest its limit, and marks a usual limit as one", async () => {
    const { v } = await shown("temps", { view: { drives: [], readings: [], parts: { cpu: part("Ryzen", 70, { limit: 95 }), gpu: part("RTX", 68, { limit: 88, limitGuess: true }) } } });
    expect(v.rows).toEqual([["Processor", "70°C", "75°C", "95°C"], ["Graphics card", "68°C", "73°C", "about 88°C"]]);
    expect(v.lead).toBe(1);
    expect(v.note).toMatch(/“about” is the usual one for parts like it/);
    expect(visualText(v, { unit: "f" })).toContain("Graphics card: now 154°F, highest today 163°F, limit about 190°F");
  });

  it("leaves out a part with no reading, and says why for a sleeping graphics chip", async () => {
    const { v } = await shown("temps", { view: { kind: "laptop", drives: [], readings: [], parts: { cpu: part("Ryzen", 50, { limit: 95 }), gpu: part("RTX", undefined, { asleep: true }) } } });
    expect(v.rows.map((r) => r[0])).toEqual(["Processor"]);
    expect(v.note).toBe("The graphics chip is switched off to save power, so it has no reading.");
  });

  it("says when the readings are old", async () => {
    expect((await shown("temps", { view: { online: false, seenAt: "2026-11-14T15:20:00Z" } })).v.note).toMatch(/^Read Sat, Nov 14, 3:20 PM, when readings last came in\./);
  });
});

it("calls out a graphics driver over a year old, never an old BIOS", async () => {
  const d = await data(), { gpu, motherboard } = d.view.parts!;
  const parts = (gpuNote: string, basic?: true) => ({ gpu: { ...gpu, driver: { ...gpu.driver!, note: gpuNote, ...(basic ? { installed: "Windows' basic driver", basic } : {}) } }, motherboard: { ...motherboard, driver: { installed: "BIOS 7D75v10", note: "From Mar 2023." } } });
  const old = (await shown("drivers", { view: { graphics: [], parts: parts("From Sep 2, 2025.") } })).v;
  expect(old.rows.map((r) => [r[0], r[3]])).toEqual([["BIOS", "3 years"], ["NVIDIA GeForce RTX 4070 SUPER", "14 months"]]);
  expect(old.lead).toBe(1);
  expect((await shown("drivers", { view: { graphics: [], parts: parts("From Oct 22, 2026.") } })).v.lead).toBeUndefined();
  const basic = (await shown("drivers", { view: { graphics: [], parts: parts("NVIDIA's driver isn't in yet.", true) } })).v;
  expect(basic.rows[basic.lead!]).toEqual(["NVIDIA GeForce RTX 4070 SUPER", "Windows' basic driver", "", ""]);
});
