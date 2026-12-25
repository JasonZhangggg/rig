import { describe, expect, it } from "vitest";
import { freeSlots, memorySlots, memoryTimings, oneKit, stickTable, type NoValue, type Reading, type UnitFacts } from "../src";
import { ramUnits } from "../src/demo/units/ram";
import { jasonRam } from "./fixtures/units/ram";

const change = (units: UnitFacts[], id: number, facts: UnitFacts["facts"]) => units.map((u, i) => (i === id ? { ...u, facts: { ...u.facts, ...facts } } : u));
const drawn = (units: UnitFacts[]) => { const t = memoryTimings(units)!; return Object.fromEntries(t.rows.map((r) => [r.label, r.cells.map((c) => c ?? "-").join(" | ")])); };

describe("the memory's slots", () => {
  it("lists every slot in the board's order, by the names printed on it, and which are free", () => {
    const slots = memorySlots(jasonRam)!;
    expect(slots.map((s) => [s.name, s.free ? "free" : `${s.mb} ${s.maker}`])).toEqual([["A1", "free"], ["A2", "8192 Corsair"], ["B1", "free"], ["B2", "8192 Corsair"]]);
    expect(slots[1]).toMatchObject({ partNumber: "CMK16GX4M2B3000C15", chips: "SK hynix chips, 1 rank" });
    expect(freeSlots(slots)).toBe("A1 and B1");
  });
  it("puts a stick's own temperature on it, by its place on the bus", () => {
    const heat = (n: number, value: number): Reading => ({ id: `d${n}`, part: "ram", name: `DIMM #${n}`, type: "temperature", value });
    expect(memorySlots(jasonRam, [heat(3, 41.2), heat(1, 38)])!.map((s) => s.temp)).toEqual([undefined, 38, undefined, 41]);
  });
  it("still counts the free slots on a board that doesn't name them, and has none for soldered memory", () => {
    const unnamed = change(jasonRam, 0, { "ram.slotMap": { why: "unsupported" } });
    expect(memorySlots(unnamed)!.map((s) => s.name || "?")).toEqual(["A2", "B2", "?", "?"]);
    expect(freeSlots(memorySlots(unnamed))).toBe("2");
    expect(memorySlots(ramUnits("pebble"))).toBeNull();
  });
});

describe("the memory's timings in one table", () => {
  it("puts now beside XMP and the nearest standard speed, and leaves out what it can't read", () => {
    const t = memoryTimings(jasonRam)!;
    expect(t.cols.map((c) => c.name)).toEqual(["Now", "XMP 1", "JEDEC"]);
    expect(drawn(jasonRam)).toEqual({
      "Speed, MT/s": "3000 | 3000 | 2133", "CAS, tCL": "- | 15 | 15", tRCD: "- | 17 | 15", tRP: "- | 17 | 15", tRAS: "- | 35 | 36",
      tRC: "- | 52 | 50", tRFC: "- | 525 | 374", "Voltage, VDD": "1.35 V | 1.35 V | 1.20 V", "Real wait": "- | 10.0 ns | 14.1 ns",
    });
    expect(t.says).toBe("Now matches XMP 1, DDR4-3000, the speed these sticks are sold for.");
    expect(t.slower).toBe(false);
    // One line says why the Now column has gaps, not one a row.
    expect(t.gaps).toMatch(/^The timings the board really set are kept in the processor's memory controller/);
  });
  it("lists every XMP and EXPO profile by name, with the memory's own voltage of three, and AMD's command rate", () => {
    expect(memoryTimings(ramUnits("atlas"))!.cols.map((c) => c.name)).toEqual(["Now", "XMP 1", "EXPO 1", "JEDEC"]);
    expect(drawn(ramUnits("atlas"))).toMatchObject({ "Voltage, VDD": "1.35 V | 1.40 V | 1.35 V | 1.10 V", "Command rate": "1T | - | - | -" });
  });
  it("says so when the memory runs at its safe speed", () => {
    const t = memoryTimings(change(jasonRam, 0, { "ram.speed": 2133, "ram.voltage": 1.2, "ram.profile": "Standard speed, DDR4-2133. XMP 1 is DDR4-3000", "ram.fast": false }))!;
    expect([t.slower, t.says]).toEqual([true, "Now matches JEDEC, the safe speed it starts at. XMP 1 is what you paid for."]);
  });
  it("shows only the speed and voltage until the sticks' own chips can be read", () => {
    const no: NoValue = { why: "pawnio" };
    const shut = jasonRam.map((u) => ({ ...u, facts: { ...u.facts, "ram.profiles": no, "ram.jedec": no, "ram.profile": no } }));
    const t = memoryTimings(shut)!;
    expect(t.cols.map((c) => c.name)).toEqual(["Now"]);
    expect(t.rows.map((r) => [r.label, r.cells[0]])).toEqual([["Speed, MT/s", "3000"], ["Voltage, VDD", "1.35 V"]]);
    expect(t.gaps).toBeUndefined();
    // The part number says what the kit is made for all the same, and whether it runs under that.
    expect([t.slower, t.says]).toEqual([false, "By its part number this kit is made for 3000 MT/s, CL15."]);
    expect(memoryTimings(change(shut, 0, { "ram.speed": 2133 }))!.slower).toBe(true);
  });
  it("gives a mixed kit's sticks columns of their own, six at most", () => {
    const other = ramUnits("forge")[1].facts["ram.jedec"];
    const mixed = change(jasonRam, 2, { "ram.profiles": { cols: [], rows: [["XMP 1", "DDR4-3200", "16-18-18-36", 54, 560, "1.35 V", "10 ns"]] }, "ram.jedec": other });
    const t = memoryTimings(mixed)!;
    expect(t.cols.map((c) => c.name)).toEqual(["Now", "A2 XMP 1", "A2 JEDEC", "B2 XMP 1", "B2 JEDEC"]);
    // Every stick runs at one speed: 3000 is the most this pair can do together, so nothing is wrong.
    expect(t.slower).toBe(false);
    expect(t.says).toMatch(/, the most these sticks can do together\.$/);
    expect(memoryTimings(change(mixed, 0, { "ram.speed": 2666 }))).toMatchObject({ slower: true, says: "Now is slower than A2 XMP 1, which is 3000 MT/s." });
  });
});

describe("the sticks", () => {
  it("shares one list between sticks that are the same, keeping each one's serial number", () => {
    const t = stickTable(jasonRam)!;
    expect([t.same, t.says]).toEqual([true, "A2 and B2 are the same"]);
    expect(t.groups.flatMap((g) => g.rows).filter((r) => r.differs).map((r) => r.row.id)).toEqual(["ram.serial", "ram.slot", "ram.bank", "ram.bus"]);
  });
  it("makes one unit of a matched pair, saying whose each stick's own facts are", () => {
    expect(oneKit(jasonRam)!.facts).toMatchObject({ "ram.part": "CMK16GX4M2B3000C15", "ram.bus": "51h (A2), 53h (B2)", "ram.bank": "BANK 1 (A2), BANK 3 (B2)" });
    expect(oneKit(change(jasonRam, 2, { "ram.size": 16384 }))).toBeNull();
    expect(oneKit(ramUnits("pebble"))).toBeNull();
  });
  it("tells unlike sticks apart by the facts that differ", () => {
    const t = stickTable(change(jasonRam, 2, { "ram.size": 16384 }))!;
    expect([t.same, t.says]).toEqual([false, "A2 and B2 are different"]);
    expect(t.groups[0].rows.find((r) => r.row.id === "ram.size")!.cells.map((c) => c.text)).toEqual(["8 GB", "16 GB"]);
  });
});
