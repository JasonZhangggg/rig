// The map of the board's lanes and a drive's health table, as their pages say them: for Jason's PC (an MSI Z370 board, an
// RTX 3070, a Seagate NVMe drive, an Optane module and a Crucial MX500 at 55%) and for the demo PCs.
import { describe, expect, it } from "vitest";
import { healthRecord, laneMap, laneOf, linkRate, parseLink, resolveBuild, smartMeaning, type FactTable, type LaneGroup, type UnitFacts } from "../src";
import { demoUnits } from "../src/demo/units";
import { z370 } from "./fixtures/units/motherboard";
import { jasonDrives } from "./fixtures/units/ssd";

const said = (groups: LaneGroup[] | null) => groups?.map((g) => [g.title, ...g.lanes.map((l) => [l.slot, l.used ? l.what ?? "?" : l.what ?? "Free", l.text, l.small].filter(Boolean).join(", "))]);
const jason = [z370, ...jasonDrives];

describe("where everything plugs in", () => {
  it("puts Jason's card on the processor and his drives behind the chipset, by their own names", () => {
    expect(said(laneMap({ units: jason }))).toEqual([
      ["Straight to the processor", "PCI_E1, RTX 3070, x16 3.0, 1.0 at rest"],
      ["Through the chipset", "M.2, Seagate FireCuda 520 SSD ZP2000GM30002, x4 3.0, slot x4 3.0", "M.2, INTEL MEMPEK1J016GAH, x2 3.0, slot x4 3.0", "SATA, CT500MX500SSD1, 6 Gb/s, drive takes 6 Gb/s"],
      ["Rig can't tell where these go", "PCI_E2, Free, x1 3.0, when filled"],
    ]);
  });
  it("calls nothing slow on a card at rest, nor on a drive faster than its slot", () => {
    expect(laneMap({ units: jason })!.flatMap((g) => g.lanes).filter((l) => l.slow)).toEqual([]);
  });
  it("says when a drive runs on fewer lanes than it and its slot both have", () => {
    const { lane, side } = laneOf(laneMap({ units: demoUnits("atlas") }), "0")!;
    expect([side, lane.slot, lane.text, lane.small, lane.slow]).toEqual(["cpu", "M2_1", "x2 4.0", "can do x4 4.0", "x2 4.0, though it and its slot can do x4 4.0"]);
  });
  it("gives AMD's chipset link its speed, and lists what's free", () => {
    const chipset = laneMap({ units: demoUnits("atlas") })!.find((g) => g.side === "chipset")!;
    expect(chipset.note).toBe("All share one x4 4.0 link, 7.9 GB/s");
    expect(chipset.lanes.filter((l) => !l.used).map((l) => `${l.slot} ${l.text}`)).toEqual(["PCI_E2 x4 4.0", "PCI_E3 x1 3.0", "M2_3 x4 4.0"]);
  });
  it("fills in the M.2 slots a board doesn't list from its specification, and says a drive's slot is a guess", () => {
    const board = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board;
    const units = structuredClone(demoUnits("atlas"));
    const mb = units.find((u) => u.part === "motherboard")!, slots = mb.facts["motherboard.slots"] as FactTable, direct = mb.facts["motherboard.direct"] as FactTable;
    slots.rows = slots.rows.filter((r) => !String(r[0]).startsWith("M2"));
    direct.rows.push(["Samsung NVMe Controller", "NVMe", "x4 PCIe 4.0 (16.0 GT/s)", "x4 PCIe 4.0 (16.0 GT/s)", "x4 PCIe 4.0 (16.0 GT/s)", "Processor", "2:0:0"]);
    const drives = [{ model: "Samsung 990 PRO", media: "nvme" as const, sizeGb: 1862, volumes: ["C: Windows"], system: true, fills: [], health: { sev: "ok" as const, text: "Healthy" }, disk: 0, unknown: [] }];
    const lanes = laneMap({ units, board, drives })!.flatMap((g) => g.lanes);
    expect(lanes.filter((l) => /^M/.test(l.slot)).map((l) => [l.slot, l.what ?? "Free", !!l.guessed])).toEqual([["M2_1", "Samsung 990 PRO", true], ["M2_2", "Free", false], ["M2_3", "Free", false]]);
    expect(lanes.find((l) => l.key === "sata-free")?.what).toBe("3 more free");
  });
  it("finds the graphics card a board places wrongly in its first long slot", () => {
    const units = structuredClone(jason);
    const f = units[0].facts, slots = f["motherboard.slots"] as FactTable, direct = f["motherboard.direct"] as FactTable;
    direct.rows.push(["NVIDIA GeForce RTX 3070", "Graphics", ...slots.rows[0].slice(5)]);
    slots.rows[0] = [...slots.rows[0].slice(0, 4), null, null, null, null, null, null];
    expect(said(laneMap({ units }))![0]).toEqual(["Straight to the processor", "PCI_E1, RTX 3070, x16 3.0, 1.0 at rest"]);
  });
  it("is left out when nothing says how the board is wired", () => {
    expect(laneMap({ units: [] })).toBeNull();
    expect(laneMap({ units: [{ ...z370, facts: { "motherboard.slots": { why: "unsupported" }, "motherboard.direct": { why: "unsupported" } } }] })).toBeNull();
  });
  it("reads links as the helper writes them", () => {
    expect([parseLink("x16 PCIe 3.0 (8.0 GT/s)"), parseLink("PCIe 4.0 x4"), parseLink("x4"), parseLink(null)]).toEqual([{ lanes: 16, gen: 3 }, { lanes: 4, gen: 4 }, { lanes: 4 }, undefined]);
    expect(linkRate({ lanes: 16, gen: 3 })).toBeCloseTo(15.76);
  });
});

const rows = (u: UnitFacts) => { const h = healthRecord(u); return "rows" in h ? h.rows : []; };
const row = (u: UnitFacts, id: string) => rows(u).find((r) => r.id === id)!;
const withRow = (u: UnitFacts, id: string, change: (r: (string | number | null)[]) => (string | number | null)[]): UnitFacts => {
  const t = u.facts["ssd.table"] as FactTable;
  return { ...u, facts: { ...u.facts, "ssd.table": { ...t, rows: t.rows.map((r) => (r[0] === id ? change(r) : r)) } } };
};
const [mx500, optane, seagate] = jasonDrives;

describe("a drive's health table", () => {
  it("says every counter on Jason's drives and the demos' in a sentence, with the bytes as the drive sent them", () => {
    for (const u of [...jasonDrives, ...(["atlas", "forge", "pebble", "comet"] as const).flatMap((p) => demoUnits(p).filter((x) => x.part === "ssd"))]) {
      expect(rows(u).length, u.name).toBeGreaterThan(10);
      for (const r of rows(u)) { expect(r.says, `${u.name} ${r.id}`).toMatch(/^[A-Z].+\.$/); expect(r.says).not.toMatch(/doesn't say|something else/); expect(r.raw).toMatch(u.kind === "nvme" ? /^[0-9A-F]{14}$/ : /^[0-9A-F]{12}$/); }
    }
  });
  it("reads the MX500's wear the way Crucial means it, and doesn't call 55% a fault", () => {
    expect(row(mx500, "CA")).toMatchObject({ name: "Life left", now: 55, worst: 55, limit: 1, value: "45", raw: "00000000002D", says: "Counts down from 100. The raw number is the percent used." });
    expect(row(mx500, "F6").value).toBe("42 TB");
    expect(rows(mx500).filter((r) => r.tone)).toEqual([]);
  });
  it("gives an NVMe drive's data in TB and its own heat limits", () => {
    expect(row(seagate, "07")).toMatchObject({ name: "Data written", value: "24.6 TB" });
    expect(row(seagate, "02").says).toBe("Too warm at 90°C, critical at 95°C.");
    expect(row(optane, "02").says).toBe("The drive's own main sensor.");
  });
  it("marks a counter only past the drive's own limit", () => {
    expect(row(withRow(mx500, "05", (r) => [r[0], r[1], 9, 9, ...r.slice(4)]), "05").tone).toBe("bad");
    expect(row(withRow(mx500, "05", (r) => [r[0], r[1], 60, 8, ...r.slice(4)]), "05").tone).toBe("look");
    expect(row(withRow(mx500, "05", (r) => [r[0], r[1], 11, 11, ...r.slice(4)]), "05").tone).toBeUndefined();
    expect(row(withRow(seagate, "03", (r) => [r[0], r[1], "4%"]), "03").tone).toBe("bad");
    expect(row(withRow(seagate, "01", (r) => [r[0], r[1], "04h"]), "01").tone).toBe("bad");
    expect(row(withRow(seagate, "05", (r) => [r[0], r[1], "103%"]), "05").tone).toBe("look");
  });
  it("keeps a number only the maker knows, and never lends it another maker's meaning", () => {
    expect(row(withRow(mx500, "F8", () => ["A5", "The maker's own", 100, 100, 0, 7]), "A5")).toMatchObject({ name: "Known only to the maker", value: "7", says: "The maker doesn't say what this is." });
    expect(smartMeaning({ model: "KINGSTON SA400S37480G", media: "ssd" }, 241)).toBeUndefined();
    expect(smartMeaning({ model: "Samsung SSD 860 EVO 1TB", media: "ssd" }, 183)?.name).toBe("Blocks that went bad in use");
  });
  it("says why there's no table", () => {
    expect(healthRecord({ ...mx500, facts: { "ssd.table": { why: "asleep", say: "The drive is resting, and reading it would wake it" } } })).toEqual({ say: "The drive is resting, and reading it would wake it" });
  });
});
