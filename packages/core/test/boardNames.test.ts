import { describe, expect, it } from "vitest";
import { boardItemFor, boardMentions, manualPageFor } from "../src/boardNames";
import { resolveBuild } from "../src/build";
import { findDiagrams } from "../src/diagrams";
import { render, sampleBoardManual } from "../src/demo/manuals";

// Atlas, the demo PC, has MSI's Tomahawk: Rig's own record of it prints CPU_FAN1, JFP1 and SYS_FAN1-4, while the demo's
// board manual prints CPU_FAN, F_PANEL and CHA_FAN1-3.
const atlas = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board.items;
const manual = render(sampleBoardManual("MSI", "MAG B650 TOMAHAWK WIFI")).pages;
const id = (name: string) => boardItemFor(name, atlas)?.id;

describe("matching a printed header name to the board", () => {
  it("matches every name the demo manual prints that means one item on Atlas's board", () => {
    const found = new Map<string, string>();
    for (const p of manual) for (const m of boardMentions(p.text, atlas)) found.set(m.text, m.item.id);
    expect(Object.fromEntries(found)).toEqual({
      F_PANEL: "fp", CPU_FAN: "cpu-fan", PUMP_FAN: "pump-fan",
      M2_1: "m2-1", M2_2: "m2-2", M2_3: "m2-3",
      "DIMM A1": "dimm-0", A1: "dimm-0", A2: "dimm-1", B1: "dimm-2", B2: "dimm-3", DIMM_A1: "dimm-0", DIMM_A2: "dimm-1", DIMM_B1: "dimm-2", DIMM_B2: "dimm-3",
      JUSB1: "jusb1", JUSB3: "jusb-c", JUSB4: "jusb-31", JAUD1: "jaud", RGB_1: "jrgb",
      CPU_PWR1: "eps", ATX_PWR1: "atx24", PCI_E1: "pcie1", PCI_E2: "pcie2", "SATA1-4": "sata",
    });
  });

  it("leaves plain the names that could be more than one item, or none", () => {
    // Case fans are SYS_FAN1-4 on the record and CHA_FAN1-3 in the manual: which is which isn't known.
    for (const n of ["CHA_FAN1", "CHA_FAN2", "SYS_FAN", "ARGB_1", "JUSB", "USB3", "B650", "RTX4070"]) expect(id(n)).toBeUndefined();
    expect(boardMentions("Plug the CPU cable into the USB port on PCIe.", atlas)).toEqual([]);
  });

  it("matches the record's own names, with or without a number or MSI's J", () => {
    expect([id("JFP1"), id("JFP2"), id("CPU_FAN1"), id("SYS_FAN3"), id("JRGB1"), id("RGB_1"), id("ATX_PWR"), id("PCI_E1")]).toEqual(["fp", "fp2", "cpu-fan", "sys-fan3", "jrgb", "jrgb", "atx24", "pcie1"]);
  });

  it("never lights another header for a number the board doesn't have", () => {
    const typical = resolveBuild({ board: { manufacturer: "ASRock", product: "H670M Pro RS" } }).board.items;
    for (const n of ["CPU_FAN2", "F_PANEL2", "JFP3", "PUMP_FAN2", "JAUD2", "ATX_PWR2", "USB_2", "USB_3"]) expect(id(n)).toBeUndefined();
    for (const n of ["CPU_FAN2", "F_PANEL2", "ATX_PWR2"]) expect(boardItemFor(n, typical)).toBeUndefined();
    expect([id("CPU_FAN1"), id("F_PANEL1"), id("PUMP_FAN1"), boardItemFor("F_PANEL1", typical)?.id, boardItemFor("CPU_FAN1", typical)?.id]).toEqual(["cpu-fan", "fp", "pump-fan", "fp", "cpu-fan"]);
  });

  it("never links the socket, heatsinks or rear ports", () => {
    expect(id("AM5")).toBeUndefined();
  });

  it("finds the front panel header on a board Rig only knows by size", () => {
    const typical = resolveBuild({ board: { manufacturer: "ASRock", product: "H670M Pro RS" } }).board.items;
    expect(boardItemFor("F_PANEL", typical)?.kind).toBe("front-panel");
    expect(boardItemFor("CPU_FAN", typical)?.id).toBe("cpu-fan");
  });

  it("says where in the text each name is", () => {
    const text = "Plug the case's buttons into F_PANEL, then the fan into `CPU_FAN`.";
    expect(boardMentions(text, atlas).map((m) => [text.slice(m.start, m.end), m.item.id])).toEqual([["F_PANEL", "fp"], ["CPU_FAN", "cpu-fan"]]);
  });
});

describe("the manual page for a board item", () => {
  const diagrams = findDiagrams(manual);
  it("opens its kind's diagram, else the board layout", () => {
    const page = (n: string) => manualPageFor(boardItemFor(n, atlas)!, diagrams)?.page;
    expect([page("F_PANEL"), page("CPU_FAN"), page("A2"), page("M2_1"), page("JUSB1"), page("JAUD1")]).toEqual([9, 10, 7, 8, 12, 4]);
  });
});
