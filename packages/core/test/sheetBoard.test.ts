// The processor's, motherboard's and Windows' sheets: what someone sees on them, for a PC like Jason's (i7-9700, MSI
// Z370-A PRO), for others, and for the demo PCs.
import { describe, expect, it } from "vitest";
import { sheetOf, withoutPrivate, type UnitFacts } from "../src";
import { cpuUnits } from "../src/demo/units/cpu";
import { motherboardUnits } from "../src/demo/units/motherboard";
import { windowsUnits } from "../src/demo/units/windows";
import { i79700, i914900k, r5600x } from "./fixtures/units/cpu";
import { b550, z370 } from "./fixtures/units/motherboard";
import { windows11 } from "./fixtures/units/windows";

/** The sheet as [label, what it says] by the field's id. */
const seen = (u: UnitFacts) => Object.fromEntries(sheetOf(u).groups.flatMap((g) => g.rows).map((r) => [r.id.replace(/^\w+\./, ""), r.text ?? `(${r.say})`]));
const first = (u: UnitFacts) => sheetOf(u).groups[0].rows.map((r) => [r.label, r.text ?? `(${r.say})`]);

describe("the processor's sheet", () => {
  it("opens on what CPU-Z's first tab shows, for an i7-9700", () => {
    expect(first(i79700)).toEqual([
      ["Name", "Intel Core i7-9700"], ["Code name", "Coffee Lake-S Refresh"], ["Socket", "LGA 1151"], ["Technology", "Intel 14 nm++"], ["Cores", "8"], ["Threads", "8"], ["Kinds of core", "All the same"],
      ["Hyper-Threading (SMT)", "This model doesn't have it"], ["Max TDP", "65 W"], ["Maximum turbo power", "(No published figure)"], ["Released", "Q2 2019"], ["Memory it's made for", "DDR4-2666"], ["PCI Express", "PCIe 3.0, 16 lanes"],
    ]);
  });
  it("gives its clocks, limits, caches and exact identity", () => {
    expect(seen(i79700)).toMatchObject({
      baseMhz: "3,000 MHz", boostMhz: "4,700 MHz", busMhz: "100 MHz", multiplier: "8x to 47x", pl1: "65 W", pl2: "130 W", tau: "28 s", tjmax: "100°C", l3: "12 MB, 12-way, 64-byte line",
      revision: "R0", microcode: "0xFC", microcodeNewest: "0x104", signature: "000906ED", bus: "DMI", ppt: "(Only on AMD processors)", vminFix: "(Not needed: only some 13th and 14th Gen desktop processors)",
    });
  });
  it("says what a Ryzen can't tell, and what admin rights would add", () => {
    expect(seen(r5600x)).toMatchObject({
      codeName: "Vermeer", socket: "AM4", revision: "B2", tdp: "65 W", bus: "PCI Express, with Infinity Fabric inside", boostState: "(Needs admin rights)", microcodeNewest: "(AMD doesn't publish a list)",
      ppt: "(AMD doesn't publish where its processors keep this. Ryzen Master shows it)", maxTurboPower: "(AMD gives none)",
    });
    expect(seen(r5600x).dieSize).toMatch(/^each core die [\d.]+ mm², I\/O die [\d.]+ mm²$/);
  });
  it("tells a 14th Gen Core whether Intel's Vmin fix is in", () => {
    expect(seen(i914900k("0x123")).vminFix).toBe("Missing: update the BIOS to one with microcode 0x12F or later");
    expect(seen(i914900k("0x12F")).vminFix).toBe("In: this PC runs 0x12F or later");
    expect(seen(i914900k("0x133"))).toMatchObject({ revision: "B0", coreKinds: "8 P-cores + 16 E-cores", tdp: "125 W", maxTurboPower: "253 W" });
    const unknown = i914900k("0x123");
    unknown.facts["cpu.microcode"] = { why: "unsupported" };
    expect(seen(unknown).vminFix).toMatch(/Rig can't tell/);
  });
});

describe("the motherboard's sheet", () => {
  it("names the board and its chips from their ids, for an MSI Z370-A PRO", () => {
    expect(first(z370)).toEqual([
      ["Manufacturer", "Micro-Star International Co., Ltd."], ["Model", "Z370-A PRO (MS-7B48)"], ["Revision", "1.0"], ["Chipset", "Intel Z370 (rev. 00)"], ["Processor side", "Intel 8th/9th Gen Core Processor 8 Cores (rev. 0D)"],
      ["Super I/O (LPCIO)", "Nuvoton NCT6797D"], ["Processor socket", "LGA1151"], ["PCI Express", "PCIe 3.0 (8.0 GT/s)"], ["USB", "USB 3, xHCI 1.0"],
    ]);
    expect(seen(z370)).toMatchObject({ biosVersion: "2.D0", biosDate: "Aug 9, 2024", biosSize: "16 MB", memMax: "64 GB", me: "11.8.93.4452 (Consumer SKU)", agesa: "(Only on AMD boards)", gpuLinkMax: "x16 PCIe 3.0 (8.0 GT/s)", uefi: "Yes" });
  });
  it("takes AMD's exact chipset from the board's name, as the chip only says its series", () => {
    expect(seen(b550)).toMatchObject({ chipset: "AMD B550 (rev. 00)", hostBridge: "AMD Starship/Matisse (rev. 00)", agesa: "ComboAm4v2PI 1.2.0.7", superIo: "(Needs the sensor driver)" });
    const plain = structuredClone(b550);
    plain.facts["motherboard.model"] = "Custom board";
    expect(seen(plain).chipset).toBe("AMD 500 Series (rev. 00)");
  });
  it("keeps serial numbers and long lists on the PC", () => {
    const sent = seen(withoutPrivate([z370])[0]);
    expect([sent.serial, sent.uuid, sent.pci, sent.acpi]).toEqual(Array(4).fill("(Shown in Rig on the PC itself)"));
    expect(sent.model).toBe("Z370-A PRO (MS-7B48)");
    expect(seen(withoutPrivate([windows11])[0])).toMatchObject({ computer: "(Shown in Rig on the PC itself)", user: "(Shown in Rig on the PC itself)", build: "26200.1742" });
  });
});

describe("Windows' sheet", () => {
  it("gives its version and what guards it", () => {
    expect(seen(windows11)).toMatchObject({ edition: "Windows 11 Home", version: "25H2", build: "26200.1742", installed: "Jan 10, 2026", hvci: "On", iommu: "On (VT-d)", dotnet: ".NET Framework 4.8.09221, .NET 8.0.22", whea: "None in the last 30 days" });
  });
});

describe("the demo PCs' sheets", () => {
  for (const pc of ["atlas", "pebble", "comet", "forge"] as const) it(`answers every row for ${pc} in its own terms`, () => {
    for (const u of [cpuUnits, motherboardUnits, windowsUnits].flatMap((f) => f(pc))) {
      const rows = sheetOf(u).groups.flatMap((g) => g.rows);
      // The plain "Not reported by this part" means a fact was forgotten.
      expect(rows.filter((r) => r.why === "old" || r.say === "Not reported by this part").map((r) => r.id)).toEqual([]);
      expect(rows.filter((r) => r.text).length).toBeGreaterThan(rows.length / 2);
    }
  });
});
