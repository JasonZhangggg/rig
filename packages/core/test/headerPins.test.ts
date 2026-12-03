import { describe, expect, it } from "vitest";
import { layoutFromReading, type LayoutReading } from "../src/boardLayout";
import { resolveBuild, type BoardItem } from "../src/build";
import { headerPins, pinNumber } from "../src/headerPins";
import asrock from "./fixtures/layout-asrock-b650m-pro-rs.json";

/** What each printed pin number carries, as the board view shows it, with the pins that aren't there. */
const byNumber = (it: Pick<BoardItem, "pins">) => {
  const p = it.pins!;
  const named: Record<number, string> = {};
  const missing: number[] = [];
  for (let i = 0; i < p.cols * p.rows; i++) {
    if (p.missing?.includes(i)) missing.push(pinNumber(it, i));
    else if (p.names?.[i]) named[pinNumber(it, i)] = p.names[i];
  }
  return { named, missing: missing.sort((a, b) => a - b) };
};

const panel = {
  1: "HDD LED +", 2: "Power LED +", 3: "HDD LED −", 4: "Power LED −", 5: "Reset", 6: "Power switch", 7: "Reset", 8: "Power switch",
};

describe("which pin is which on a board's headers", () => {
  it("names every front panel pin on a board Rig has no layout for, as its maker wires it", () => {
    const b = resolveBuild({ board: { manufacturer: "ASRock", product: "H670M Pro RS" } }).board;
    const fp = b.items.find((i) => i.kind === "front-panel")!;
    expect(fp.name).toBe("PANEL1");
    expect(byNumber(fp)).toEqual({ named: panel, missing: [10] });
    expect(fp.pins).toMatchObject({ from: "maker", maker: "ASRock" });
  });

  it("gives a typical board its front USB and audio headers, with their pins named", () => {
    const b = resolveBuild({ board: { manufacturer: "ASRock", product: "H670M Pro RS" } }).board;
    const audio = b.items.find((i) => i.kind === "audio")!;
    expect(byNumber(audio).missing).toEqual([8]);
    expect(byNumber(audio).named).toMatchObject({ 1: "Mic", 3: "Mic", 5: "Headphones", 9: "Headphones", 2: "Ground" });
    const usb2 = b.items.find((i) => i.label === "USB 2 front header")!;
    expect(byNumber(usb2)).toEqual({ named: { 1: "+5V", 2: "+5V", 3: "Data −", 4: "Data −", 5: "Data +", 6: "Data +", 7: "Ground", 8: "Ground" }, missing: [9] });
    expect(b.items.some((i) => i.label === "USB 3 front header (19-pin)")).toBe(true);
  });

  it("names the same pins whether the header lies along the board or stands on end", () => {
    const along = byNumber({ pins: headerPins("fp", { maker: "MSI", name: "JFP1", wide: true })! });
    const upright = byNumber({ pins: headerPins("fp", { maker: "MSI", name: "JFP1", wide: false })! });
    expect(upright).toEqual(along);
    expect(byNumber({ pins: headerPins("usb2", { wide: false })! }).missing).toEqual([9]);
    expect(byNumber({ pins: headerPins("audio", { wide: false })! }).missing).toEqual([8]);
  });

  it("names the front panel pins on a layout read from the manual", () => {
    const b = layoutFromReading({ maker: "ASRock", model: "B650M Pro RS WiFi", page: 10, reading: asrock as LayoutReading });
    const fp = b.items.find((i) => i.name === "PANEL1")!;
    expect(byNumber(fp)).toEqual({ named: panel, missing: [10] });
    for (const name of ["USB_5_6", "USB_7_8"]) expect(byNumber(b.items.find((i) => i.name === name)!).missing).toEqual([9]);
    expect(byNumber(b.items.find((i) => i.name === "HD_AUDIO1")!).missing).toEqual([8]);
  });

  it("doesn't give a speaker header the front panel's names", () => {
    const b = layoutFromReading({ maker: "ASRock", model: "B650M Pro RS WiFi", page: 10, reading: asrock as LayoutReading });
    const spk = b.items.find((i) => i.name === "SPK_PLED1")!;
    expect(Object.values(byNumber(spk).named)).not.toContain("Reset");
  });

  it("falls back to the layout most boards use, and says so, for a maker Rig has none for", () => {
    const b = resolveBuild({ board: { manufacturer: "Biostar", product: "B650MT" } }).board;
    const fp = b.items.find((i) => i.kind === "front-panel")!;
    expect(byNumber(fp).named).toEqual(panel);
    expect(fp.pins?.from).toBe("typical");
  });
});
