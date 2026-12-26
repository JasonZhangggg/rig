// What someone reads on the memory's and the drives' sheets, on Jason's PC, on another maker's, and on PCs that can't
// answer everything.
import { describe, expect, it } from "vitest";
import { cleanPartFacts, sheetOf, withoutPrivate, type SheetRow, type UnitFacts } from "../src";
import { ramUnits } from "../src/demo/units/ram";
import { ssdUnits } from "../src/demo/units/ssd";
import { jasonRam } from "./fixtures/units/ram";
import { jasonDrives } from "./fixtures/units/ssd";

const rows = (u: UnitFacts) => new Map<string, SheetRow>(sheetOf(u).groups.flatMap((g) => g.rows).map((r) => [r.label, r]));
/** What the row says: its value, or the reason there is none in brackets. */
const says = (u: UnitFacts, label: string) => { const r = rows(u).get(label); return r ? r.text ?? `(${r.say})` : undefined; };
const all = [...jasonRam, ...jasonDrives, ...(["atlas", "pebble", "comet", "forge"] as const).flatMap((pc) => [...ramUnits(pc), ...ssdUnits(pc)])];

describe("every sheet", () => {
  it("answers each row the helper is asked for, and never blames an old helper", () => {
    expect(all.flatMap((u) => [...rows(u).values()].filter((r) => r.why === "old").map((r) => `${u.name}: ${r.label}`))).toEqual([]);
  });
  it("keeps the helper's answers whole on their way in", () => {
    expect(cleanPartFacts({ units: all, at: 1 }, 1).units).toEqual(all);
  });
});

describe("memory", () => {
  it("says what's in the PC and whether it runs at the speed it was sold for", () => {
    const u = jasonRam[0];
    expect(["Total", "Type", "Sticks", "Slots in use", "Channels", "Speed now", "Clock now", "Profile in use", "XMP or EXPO on", "Timings of that profile", "Real wait", "Bandwidth at most"].map((l) => says(u, l))).toEqual([
      "16 GB", "DDR4", "2 × 8 GB", "2 of 4", "Dual channel (2 × 64-bit)", "3000 MT/s", "1,500 MHz", "XMP 1, DDR4-3000", "Yes", "15-17-17-35", "10 ns", "48 GB/s",
    ]);
  });
  it("lists each stick's own chip: who made it, its ranks and every speed it offers", () => {
    const u = jasonRam[1];
    expect(["Maker", "Part number", "Made", "Chip maker", "Chip size", "Ranks", "XMP", "Fastest standard speed"].map((l) => says(u, l))).toEqual(["Corsair", "CMK16GX4M2B3000C15", "Week 12, 2019", "SK hynix", "8 Gbit", "1", "2.0", "2133 MT/s"]);
    expect(rows(u).get("Profiles")?.value).toMatchObject({ rows: [["XMP 1", "DDR4-3000", "15-17-17-35", 52, 525, "1.35 V", "10 ns"]] });
    expect(says(u, "Power chip (PMIC)")).toBe("(Only DDR5 sticks have one)");
  });
  it("reads an AMD PC's DDR5 kit on its EXPO profile, with two halves to each channel", () => {
    const [u, stick] = ramUnits("atlas");
    expect(["Channels", "Profile in use", "Timings of that profile", "Bandwidth at most"].map((l) => says(u, l))).toEqual(["Dual channel (4 × 32-bit)", "EXPO 1, DDR5-6000", "30-38-38-96", "96 GB/s"]);
    expect(says(stick, "Power chip (PMIC)")).toBe("Richtek PMIC5100");
  });
  it("says a laptop's memory is soldered on, without a page of rows about a chip it doesn't have", () => {
    const [u, chips] = ramUnits("pebble");
    expect(says(u, "Sticks")).toBe("8 × 2 GB, soldered on");
    expect(says(u, "Channels")).toBe("Dual channel (8 × 16-bit)");
    expect(says(u, "Bandwidth at most")).toBe("119.5 GB/s");
    expect(says(u, "Real wait")).toBe("(Soldered memory has no chip of its own to read this from)");
    expect(sheetOf(chips).groups.map((g) => g.title)).toEqual(["Stick"]);
  });
  it("gives the reason for what needs the sensor driver, down to the rows Rig works out", () => {
    const u: UnitFacts = { ...jasonRam[0], facts: { ...jasonRam[0].facts, "ram.timings": { why: "pawnio" } } };
    expect(says(u, "Real wait")).toBe("(Needs the sensor driver)");
  });
});

describe("drives", () => {
  const [mx500, optane, seagate] = jasonDrives;
  it("explains why a worn drive is still healthy, and how far it is through its rating", () => {
    expect(says(mx500, "Health")).toBe("Healthy, 55% life left");
    expect(says(mx500, "What decided it")).toContain("That's wear from use, not a fault");
    expect(["Powered on", "Unsafe shutdowns", "Written by the PC", "Written to the flash", "Write amplification", "Rated for", "Of that, used"].map((l) => says(mx500, l))).toEqual(["12,242 hours", "118", "42 TB", "176.4 TB", "4.2 times", "180 TB", "23.3%"]);
    expect(["Link now", "Standard", "Form", "NCQ"].map((l) => says(mx500, l))).toEqual(["SATA 6 Gb/s", "ACS-4, SATA 3.3", "2.5 inch", "Yes"]);
  });
  it("shows an NVMe drive's link now and at most, its limits and its spare space", () => {
    expect(["Letters", "Link now", "Link at most", "Standard", "Too warm at", "Spare space left", "Critical warning", "Rated for"].map((l) => says(seagate, l))).toEqual(["C:", "PCIe 3.0 x4", "PCIe 4.0 x4", "NVMe 1.3", "90°C", "100%", "None", "3,600 TB"]);
    expect(says(optane, "Power-loss protection")).toBe("Not needed: it has no write cache to lose");
  });
  it("lists a SATA drive's features only for SATA drives, and NVMe's only for NVMe", () => {
    expect(rows(mx500).has("Power states")).toBe(false);
    expect(rows(seagate).has("NCQ")).toBe(false);
  });
  it("warns about a hard drive's bad spots before anything else", () => {
    const hdd = ssdUnits("atlas")[1];
    expect(says(hdd, "Health")).toBe("Healthy");
    expect(says(hdd, "Life left")).toBe("(Hard drives don't count wear)");
    const table = hdd.facts["ssd.table"] as { cols: string[]; rows: (string | number | null)[][] };
    const failing: UnitFacts = { ...hdd, facts: { ...hdd.facts, "ssd.table": { ...table, rows: table.rows.map((r) => (r[0] === "C5" ? [...r.slice(0, 5), 24] : r)) } } };
    expect(says(failing, "Health")).toBe("May be failing");
    expect(says(failing, "What decided it")).toBe("24 spots it can't read");
  });
  it("believes a drive that says it's failing, whatever else it counts", () => {
    expect(says({ ...mx500, facts: { ...mx500.facts, "ssd.selfCheck": "It says it's failing" } }, "Health")).toBe("It says it's failing");
    expect(says({ ...seagate, facts: { ...seagate.facts, "ssd.warning": "Spare space is low" } }, "What decided it")).toBe("Its critical warning: spare space is low");
  });
  it("tells a Samsung drive's controller from another maker's", () => {
    const samsung = ssdUnits("atlas")[0];
    expect(says(samsung, "Controller fits the name")).toBe("Yes");
    expect(says({ ...samsung, facts: { ...samsung.facts, "ssd.controller": "MAXIO (1E4B)" } }, "Controller fits the name")).toBe("No");
  });
  it("keeps serial numbers and the long table on the PC, and still says what they came to", () => {
    const [sent] = withoutPrivate([mx500]);
    expect(says(sent, "Serial number")).toBe("(Shown in Rig on the PC itself)");
    expect(says(sent, "Every counter")).toBe("(Shown in Rig on the PC itself)");
    expect(["Health", "Life left", "Powered on", "Written by the PC", "Write amplification", "Bad spots moved"].map((l) => says(sent, l))).toEqual(["Healthy, 55% life left", "55%", "12,242 hours", "42 TB", "4.2 times", "0"]);
    expect(JSON.stringify(sent)).not.toContain(mx500.facts["ssd.serial"] as string);
  });
  it("says a resting hard drive is asleep instead of waking it", () => {
    const asleep = { why: "asleep" as const, say: "The drive is resting, and reading it would wake it" };
    const hdd: UnitFacts = { part: "ssd", id: "1", name: "ST4000DM004", kind: "sata", facts: { "ssd.kind": "Hard drive", "ssd.table": asleep, "ssd.life": asleep, "ssd.selfCheck": asleep } };
    expect(says(hdd, "Health")).toBe("(The drive is resting, and reading it would wake it)");
    expect(says(hdd, "Bad spots moved")).toBe("(The drive is resting, and reading it would wake it)");
  });
});
