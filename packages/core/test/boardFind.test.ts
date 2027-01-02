import { describe, expect, it } from "vitest";
import { findSpots, spotsIn, type SpotGroup } from "../src/boardFind";
import { layoutFromReading, type LayoutReading, type ReadItem, type ReaderKind } from "../src/boardLayout";
import { resolveBuild } from "../src/build";
import asrock from "./fixtures/layout-asrock-b650m-pro-rs.json";
import msi from "./fixtures/layout-msi-pro-b650-a.json";

const list = (groups: SpotGroup[]) => Object.fromEntries(groups.map((g) => [g.title, g.spots.map((s) => (s.name ? `${s.name}, ${s.code}` : s.code))]));
const codes = (groups: SpotGroup[]) => groups.flatMap((g) => g.spots.map((s) => s.code));

// Every connector MSI's Z370-A PRO manual names on its overview page, in the order its text has them.
const printed: [string, ReaderKind][] = [
  ["BAT1", "battery"], ["PCI_E1", "pcie"], ["PCI_E2", "pcie"], ["JCOM1", "other"], ["SYS_FAN1", "fan"], ["PCI_E3", "pcie"], ["PCI_E4", "pcie"], ["PCI_E5", "pcie"], ["JTBT1", "other"], ["PCI_E6", "pcie"],
  ["CPU_PWR1", "eps"], ["ATX_PWR1", "atx24"], ["JUSB3", "usb3"], ["SYS_FAN3", "fan"], ["JUSB1", "usb2"], ["JBAT1", "jumper"], ["JUSB4", "usb3"], ["SATA2", "sata"], ["SATA1", "sata"], ["M2_1", "m2"],
  ["DIMMA1", "dimm"], ["DIMMA2", "dimm"], ["DIMMB1", "dimm"], ["DIMMB2", "dimm"], ["SYS_FAN4", "fan"], ["SYS_FAN2", "fan"], ["JCI1", "jumper"], ["JFP1", "fp"], ["JFP2", "fp"], ["CPU_FAN1", "fan"], ["PUMP_FAN1", "fan"],
  ["JUSB2", "usb2"], ["JLPT1", "other"], ["JAUD1", "audio"], ["JTPM1", "tpm"],
];
const z370 = layoutFromReading({ maker: "MSI", model: "Z370-A PRO", page: 20, reading: { board: [0, 0, 1000, 1250], items: printed.map(([n, k], i): ReadItem => [n, k, 20 + (i % 7) * 130, 20 + Math.floor(i / 7) * 200, 90 + (i % 7) * 130, 60 + Math.floor(i / 7) * 200]) } }).items;
const spots = spotsIn(printed.map(([n]) => n).join(" "), z370);

describe("the connectors a manual's page names", () => {
  it("says what each of the Z370-A PRO's 35 is, by what it's for", () => {
    expect(list(spots)).toEqual({
      Power: ["24-pin power, ATX_PWR1", "Processor power, CPU_PWR1"],
      Fans: ["Processor fan, CPU_FAN1", "Pump or fan, PUMP_FAN1", "Case fan 1, SYS_FAN1", "Case fan 2, SYS_FAN2", "Case fan 3, SYS_FAN3", "Case fan 4, SYS_FAN4"],
      "Case buttons and lights": ["Front panel header, JFP1", "Speaker header, JFP2"],
      USB: ["USB 2 header, JUSB1", "USB 2 header, JUSB2", "USB 3 front header, JUSB3", "USB 3 front header, JUSB4"],
      Storage: ["M.2 slot, M2_1", "SATA port, SATA1", "SATA port, SATA2"],
      Memory: ["Memory slot A1, DIMMA1", "Memory slot A2, DIMMA2", "Memory slot B1, DIMMB1", "Memory slot B2, DIMMB2"],
      "Expansion slots": ["Graphics card slot, PCI_E1", ...[2, 3, 4, 5, 6].map((n) => `PCIe slot, PCI_E${n}`)],
      Sound: ["Front audio header, JAUD1"],
      Other: ["Settings battery, BAT1", "Clear settings jumper, JBAT1", "Case-open sensor header, JCI1", "Serial port header, JCOM1", "Parallel port header, JLPT1", "Thunderbolt card header, JTBT1", "TPM header, JTPM1"],
    });
  });

  it("shows only the code where Rig doesn't know what it's for", () => {
    const board = layoutFromReading({ maker: "MSI", model: "PRO B650-A WIFI", page: 27, reading: { board: [0, 0, 400, 500], items: [["JDASH1", "other", 200, 480, 220, 490]] } }).items;
    expect(list(spotsIn("JDASH1 and JRTD3", board))).toEqual({ Other: ["JDASH1"] });
  });

  it("names a connector once, as the page prints it", () => {
    const atlas = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board.items;
    expect(list(spotsIn("F_PANEL, then CPU_FAN. F_PANEL again.", atlas))).toEqual({ Fans: ["Processor fan, CPU_FAN"], "Case buttons and lights": ["Front panel header, F_PANEL"] });
  });
});

describe("finding one by typing", () => {
  const find = (q: string) => codes(findSpots(spots, q));
  it.each([
    ["sys_fan1", ["SYS_FAN1"]], ["sysfan1", ["SYS_FAN1"]], ["case fan 3", ["SYS_FAN3"]], ["jfp", ["JFP1", "JFP2"]],
    ["fan", ["CPU_FAN1", "PUMP_FAN1", "SYS_FAN1", "SYS_FAN2", "SYS_FAN3", "SYS_FAN4"]],
    ["case buttons", ["JFP1", "JFP2"]], ["sys fan 1", ["SYS_FAN1"]], ["cpu", ["CPU_PWR1", "CPU_FAN1"]], ["m.2", ["M2_1"]], ["sound", ["JAUD1"]], ["usb 3", ["JUSB3", "JUSB4"]], ["serial", ["JCOM1"]],
    // Words that aren't on the list, which Ask already knows.
    ["headphones", ["JAUD1"]], ["power button", ["JFP1"]], ["graphics", ["PCI_E1"]],
    ["zebra", []],
  ])("%s", (q, want) => expect(find(q)).toEqual(want));

  it("goes by the kind of USB, not the number in the code", () => {
    // This board's JUSB2 is a USB 3 header and its JUSB3 a USB 2 one.
    const board = layoutFromReading({ maker: "MSI", model: "PRO B650-A WIFI", page: 27, reading: msi as LayoutReading }).items;
    const usb = spotsIn("JUSB1 JUSB2 JUSB3 JUSB4", board);
    expect([codes(findSpots(usb, "usb 2")), codes(findSpots(usb, "usb 3")), codes(findSpots(usb, "jusb2"))]).toEqual([["JUSB3", "JUSB4"], ["JUSB1", "JUSB2"], ["JUSB2"]]);
  });

  it("lists everything until something is typed", () => expect(codes(findSpots(spots, "  "))).toHaveLength(35));

  it("finds a code another maker prints", () => {
    const board = layoutFromReading({ maker: "ASRock", model: "B650M Pro RS WiFi", page: 10, reading: asrock as LayoutReading }).items;
    expect(list(findSpots(spotsIn("ATXPWR1 TB1 CLRCMOS1 PANEL1 SPK_PLED1 USB_5_6", board), "thunderbolt"))).toEqual({ Other: ["Thunderbolt card header, TB1"] });
  });
});
