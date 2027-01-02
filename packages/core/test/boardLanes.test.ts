// The motherboard page's table of slots and ports, and what the board still has room for: for a desktop like the owner's, the
// demo PCs, and boards that say less.
import { describe, expect, it } from "vitest";
import { boardLanes, boardUsage, laneMap, memorySeats, resolveBuild, usageWithLanes, usbUse, whatFits, type AddInput, type BoardFacts, type BoardShape, type FactTable, type ManualFacts, type UnitFacts } from "../src";
import { demoUnits } from "../src/demo/units";
import { z370 } from "./fixtures/units/motherboard";
import { jasonDrives } from "./fixtures/units/ssd";

const jason = [z370, ...jasonDrives];
const lanesOf = (units: UnitFacts[]) => boardLanes(laneMap({ units }), units)!;
const row = (units: UnitFacts[], key: string) => lanesOf(units).find((r) => r.key === key)!;
/** A side's rows as they read across: slot, what's in it, link now, slot at most. */
const names = (units: UnitFacts[], side: string) => lanesOf(units).filter((r) => r.side === side).map((r) => [r.slot, [r.name, r.small].filter(Boolean).join(" "), r.now ?? "-", r.most ?? "-"].join(" | "));

describe("the board's lanes, as rows", () => {
  it("puts each part of a PC like Jason's on its side, and what it can't place on neither", () => {
    expect(names(jason, "cpu")).toEqual(["Memory | 2 of 4 slots in use takes 64 GB | - | -", "PCI_E1 | RTX 3070 | x16 1.1, at rest | x16 3.0"]);
    expect(names(jason, "chipset")).toEqual(["M.2 | Seagate FireCuda 520 SSD ZP2000GM30002 C: | x4 3.0 | x4 3.0", "M.2 | INTEL MEMPEK1J016GAH | x2 3.0 | x4 3.0", "SATA | CT500MX500SSD1 D: | 6 Gb/s | -"]);
    expect(names(jason, "unknown")).toEqual(["PCI_E2 | Free | - | x1 3.0", "Built in | Network Intel I219-V | - | -", "Built in | Sound Realtek ALC892 | - | -"]);
  });
  it("gives each free slot a row of its own with what it can do", () => {
    expect(lanesOf(demoUnits("atlas")).filter((r) => r.kind === "free").map((r) => [r.slot, r.name, r.most ?? ""].join(" "))).toEqual(["M2_2 Free x4 4.0", "PCI_E2 Free x4 4.0", "PCI_E3 Free x1 3.0", "M2_3 Free x4 4.0"]);
  });
  it("warns about a drive on half its lanes", () => {
    expect(row(demoUnits("atlas"), "slot-3")).toMatchObject({ look: "On 2 of 4 lanes", now: "x2 4.0", most: "x4 4.0" });
  });
  it("places built-in chips only by their own address", () => {
    const side = (units: UnitFacts[]) => row(units, "sound").side;
    expect(side(demoUnits("forge"))).toBe("chipset");
    expect(side(demoUnits("atlas"))).toBe("unknown");
  });
  it("still lists the memory and what's built in without a map", () => {
    expect(boardLanes(null, jason)!.map((r) => `${r.slot}: ${r.name}`)).toEqual(["Memory: 2 of 4 slots in use", "Built in: Network", "Built in: Sound"]);
    expect(boardLanes(null, [])).toBeNull();
  });
  it("counts no memory slots on a laptop with its memory soldered on", () => {
    expect(memorySeats(demoUnits("pebble"))).toBe("built in");
    expect(row(demoUnits("pebble"), "memory").name).toBe("Built in");
  });
});

describe("the USB ports", () => {
  it("finds a drive on a slow port, and counts the free ones by kind", () => {
    const use = usbUse(demoUnits("forge").find((u) => u.part === "motherboard"))!;
    expect(use).toMatchObject({ used: 2, free: 4, slow: [{ name: "Backup Plus", runs: "480 Mbit/s" }] });
    expect(use.kinds.reduce((n, k) => n + k.count, 0)).toBe(4);
  });
  it("says nothing where Windows lists none", () => expect(usbUse(z370)).toBeUndefined());
});

const tomahawk = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board;
const facts: BoardFacts = { memory: [{ slot: "DIMM_A2", gb: 16 }, { slot: "DIMM_B2", gb: 16 }], memorySlots: 4, drives: [], fans: [] };
const fits = (units: UnitFacts[], board: BoardShape, more: Partial<AddInput> = {}) => {
  const lanes = laneMap({ units }), places = whatFits({ board, usage: usageWithLanes(boardUsage(board, facts, {}), lanes), lanes, units, ...more });
  return Object.fromEntries(places.map((p) => [p.kind, p]));
};

describe("what the board has room for", () => {
  it("offers the fastest free M.2 slot first and names the others", () => {
    expect(fits(demoUnits("atlas"), tomahawk).m2).toMatchObject({ short: "2 free", title: "M2_2", lines: ["x4 4.0, 7.9 GB/s", "Also free: M2_3"] });
  });
  it("says what the board's own record says two slots share, and nothing where it's silent", () => {
    const { card, m2, sata } = fits(demoUnits("atlas"), tomahawk);
    expect(card.lines).toContain("With something in both, M2_3 and PCI_E2 each run at x2.");
    expect([...m2.lines, ...sata.lines].join(" ")).not.toMatch(/share|off|disable/i);
  });
  it("points at the manual's page where only the manual says what's shared", () => {
    const manual = { m2Slots: { value: [{ name: "M2_2", shares: ["SATA5", "SATA6"] }], page: 31 } } as unknown as ManualFacts;
    expect(fits(demoUnits("atlas"), tomahawk, { manual }).m2).toMatchObject({ page: 31, lines: ["x4 4.0, 7.9 GB/s", "Shares lanes with SATA5 and SATA6", "Also free: M2_3"] });
  });
  it("calls a full board full", () => {
    const units = structuredClone(demoUnits("atlas")), slots = units.find((u) => u.part === "motherboard")!.facts["motherboard.slots"] as FactTable;
    slots.rows = slots.rows.filter((r) => !/^M2_[23]$/.test(String(r[0])));
    expect(fits(units, tomahawk).m2).toMatchObject({ short: "Full", title: "Every M.2 slot is taken" });
  });
  it("on a board it only knows the size of, counts what Windows counts and guesses nothing", () => {
    const typical = resolveBuild({ board: { manufacturer: "Nobody", product: "Unheard of" } }).board, places = fits(jason, typical);
    expect(places.sata).toMatchObject({ short: "Not known", ask: true });
    expect(places.memory).toMatchObject({ short: "2 free", title: "2 slots free" });
  });
  it("offers a laptop no slots it can't have", () => {
    expect(Object.keys(fits(demoUnits("pebble"), tomahawk, { laptop: true })).filter((k) => k !== "m2")).toEqual([]);
  });
});
