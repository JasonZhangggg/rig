// What Rig says of a PC's memory is that memory's own: how fast it runs, what it was sold as and who says so.
import { describe, expect, it } from "vitest";
import { biosRows, factRow, factsForAsk, findings, hardwareFacts, memoryOverclocked, memorySpeed, memoryTimings, oneKit, ratedLatency, ratedSpeed, sheetOf, slowMemory, stickTable, suggestUpgrades, unitsOf, type UnitFacts } from "../src";
import { inventory, units, z370 } from "./fixtures/z370";

const sticks = units.filter((u) => u.kind === "stick");

describe("four sticks sold as 2400, run at 2933", () => {
  it("runs at 2933, overclocked from 2400 CL16 as the part number says", () => {
    expect(memorySpeed(units)).toEqual({ type: "DDR4", now: 2933, rated: { mts: 2400, cl: 16, by: "its part number" }, overclocked: true });
    expect(memoryTimings(units)).toMatchObject({ slower: false, says: "Overclocked. Rated 2400 CL16, by the part number" });
    expect(memoryOverclocked(inventory)).toBe(true);
    expect(slowMemory(inventory)).toBeNull();
    expect(findings({ inv: inventory, snap: null, facts: null, now: 0 } as unknown as Parameters<typeof findings>[0]).map((f) => f.id)).not.toContain("mem-slow");
  });

  it("names its maker, never the code Windows gives", () => {
    expect(z370.parts!.ram.name).toBe("4 × 8 GB Crucial");
    expect(z370.parts!.ram.specs).toEqual(expect.arrayContaining([["Speed", "2933 MT/s, overclocked"], ["Rated speed", "2400 CL16, by the part number"]]));
    expect(JSON.stringify([z370.parts, z370.board, factsForAsk(units)])).not.toContain("859B");
  });

  it("isn't said to run at its rated speed among the BIOS settings", () => {
    const memory = biosRows(z370.board, null).find((r) => r.key === "memory")!;
    expect(memory.value).toBe("Runs at 2933 MT/s, overclocked. Rated for 2400");
    expect(memory.state).toBe("unknown");
  });

  it("is two kinds of stick, not one kit", () => {
    expect(oneKit(units)).toBeNull();
    expect(stickTable(units)).toMatchObject({ same: false });
    expect(factRow(units.find((u) => u.kind === "all"), "ram.alike")?.text).toBe("No");
  });

  it("only gives the processor's memory limit as that, in the page and to Ask", () => {
    for (const u of units) for (const r of sheetOf(u).groups.flatMap((g) => g.rows)) if (r.text?.includes("2666")) expect([r.id, r.label, r.said]).toEqual(["cpu.memory", "Memory it's made for", "the maker's limit"]);
    const asked = factsForAsk(units)!;
    expect(asked.flatMap((p) => Object.values(p.facts).flatMap((g) => Object.entries(g))).filter(([, v]) => v.includes("2666"))).toEqual([["Memory it's made for", "DDR4-2666 (the maker's limit)"]]);
    expect(JSON.stringify([z370.parts, z370.issues])).not.toContain("2666");
  });

  it("doesn't take an older helper's rated speed, which was the board's overclocked one", () => {
    const old = sticks.map((u): UnitFacts => ({ ...u, facts: { ...u.facts, "ram.rated": 2933 } }));
    expect(["HX433C16FB3/8", "HX434C16FB3/8", "HX436C17PB3/16"].map(ratedSpeed)).toEqual([3333, 3466, 3600]);
    for (const u of old) expect(factRow(u, "ram.ratedSpeed")).toMatchObject({ value: 2400, said: "by its part number" });
  });
});

describe("what to buy", () => {
  it("is more of what the kit was sold as, not what it's set to", () => {
    const two = { ...inventory, memory: { ...inventory.memory, totalMb: 16384, modules: inventory.memory.modules.slice(0, 2) } };
    expect(suggestUpgrades(two).map((u) => u.title)).toContain("Add 2 × 8 GB at 2400 MT/s");
  });
  it("goes by the kind of memory the sticks say they are, not by how fast they run", () => {
    const odd = { ...inventory, cpu: { ...inventory.cpu, name: "Some processor" }, board: { ...inventory.board, product: "" }, memory: { ...inventory.memory, modules: inventory.memory.modules.map((m) => ({ ...m, speedMhz: 4800 })) } };
    expect(hardwareFacts(odd).memory.ddr).toBe(4);
  });
});

describe("a stick's rated speed", () => {
  const stick = (facts: UnitFacts["facts"]): UnitFacts => ({ part: "ram", id: "a", name: "", kind: "stick", facts });
  const listed = { cols: ["Profile", "Speed", "CL-tRCD-tRP-tRAS"], rows: [["XMP 1", "DDR4-2666", "16-18-18-38"]] };

  it("is its own list's before its part number's, and says which", () => {
    expect(factRow(stick({ "ram.part": "BLS8G4D240FSC", "ram.profiles": listed }), "ram.ratedSpeed")).toMatchObject({ value: 2666, from: "sum" });
    expect(factRow(stick({ "ram.part": "BLS8G4D240FSC", "ram.profiles": listed }), "ram.ratedSpeed")!.said).toBeUndefined();
  });

  it("is unknown when neither says, whatever it runs at", () => {
    expect(factRow(stick({ "ram.part": "M378A1K43EB2-CWE", "ram.now": 2933 }), "ram.ratedSpeed")).toMatchObject({ say: "Rated speed unknown: its part number doesn't say" });
  });

  it("isn't given for a set with a stick nobody can place", () => {
    const all = unitsOf(units, "ram")[0];
    expect(memorySpeed([all, sticks[0], stick({ "ram.part": "XYZ" })])).toEqual({ type: "DDR4", now: 2933, overclocked: false });
  });

  it("reads Crucial's first Ballistix numbers, and the speeds two digits cut short", () => {
    expect(["BLS8G4D240FSC.16FARG", "BLS2K16G4D240FSB", "BLS8G4D26BFSC", "BLE8G4D26AFEA", "BLS8G4D30AESBK", "BLS2K8G4D32AESBK", "BL2K8G26C16U4B", "HX426C16FB3/8", "KF437C19BB1/8"].map(ratedSpeed))
      .toEqual([2400, 2400, 2666, 2666, 3000, 3200, 2666, 2666, 3733]);
    expect(["BLS8G4D240FSC.16FBD", "BLS8G4D30AESBK", "BLT8G4D240FT"].map(ratedLatency)).toEqual([16, null, null]);
    expect(["BLS8G3D1609DS1S00", "CT8G4DFD824A"].map(ratedSpeed)).toEqual([null, null]);
  });
});

describe("a board's memory in its slots", () => {
  it("names the maker there too", () => {
    expect(z370.board!.memory.map((m) => m.maker)).toEqual(["Crucial", "Crucial", "Crucial", "Crucial"]);
  });
});
