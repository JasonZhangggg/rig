import { describe, expect, it } from "vitest";
import { resolveBuild, specLine, specLines } from "../src";

const tomahawk = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board;
const item = (id: string) => tomahawk.items.find((i) => i.id === id)!;

describe("a slot's wiring in plain words", () => {
  it("says how fast each slot is and where its lanes come from, as MSI's specification gives it", () => {
    expect(specLine(item("pcie1"))).toBe("PCIe 4.0 x16, from the processor");
    expect(specLine(item("pcie2"))).toBe("PCIe 4.0 x2, from the chipset");
    expect(specLine(item("pcie3"))).toBe("PCIe 3.0 x1, from the chipset");
    expect(specLine(item("m2-1"))).toBe("PCIe 4.0 x4, from the processor");
    expect(specLine(item("m2-3"))).toBe("PCIe 4.0 x4, from the chipset");
  });

  it("names what a slot shares from either side", () => {
    expect(specLines(item("m2-3"), tomahawk)).toEqual(["PCIe 4.0 x4, from the chipset", "With something in both, M2_3 and PCI_E2 each run at x2."]);
    expect(specLines(item("pcie2"), tomahawk)).toEqual(["PCIe 4.0 x2, from the chipset", "With something in both, M2_3 and PCI_E2 each run at x2."]);
    expect(specLines(item("m2-1"), tomahawk)).toEqual(["PCIe 4.0 x4, from the processor"]);
  });

  it("says nothing for a slot whose wiring Rig doesn't know", () => {
    const typical = resolveBuild({}).board;
    expect(typical.items.filter((i) => i.kind === "pcie" || i.kind === "m2").map((i) => specLines(i, typical))).toEqual(typical.items.filter((i) => i.kind === "pcie" || i.kind === "m2").map(() => []));
  });
});
