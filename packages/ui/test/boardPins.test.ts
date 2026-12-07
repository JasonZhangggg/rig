import { describe, expect, it } from "vitest";
import { resolveBuild } from "@rig/core";

const { pinGroups, pinNote } = await import("../src/boardScene");

const board = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board;
const item = (id: string) => board.items.find((i) => i.id === id)!;
const said = (id: string) => Object.fromEntries(pinGroups(item(id)).map((g) => [g.name, g.pins.map((p) => `${p.number}${p.sign}`).join(" ")]));

describe("the board view's pin map", () => {
  it("names the front panel pins as MSI's manual does", () => {
    expect(said("fp")).toEqual({ "HDD LED": "1+ 3−", "Power LED": "2+ 4−", Reset: "5 7", "Power switch": "6 8" });
  });

  it("lists fan header pins in order, each its own wire", () => {
    expect(said("cpu-fan")).toEqual({ Ground: "1", "+12V": "2", Speed: "3", PWM: "4" });
  });

  it("leaves out a header's missing pin", () => {
    expect(Object.values(said("jargb1")).join(" ")).toBe("1 2 4");
  });

  it("gives every kind of plug its own color", () => {
    const colors = pinGroups(item("fp")).map((g) => g.color);
    expect(new Set(colors).size).toBe(colors.length);
  });

  it("names the front USB and audio pins, and leaves out the pin each plug's blocked hole covers", () => {
    expect(said("jusb1")).toEqual({ "+5V": "1 2", Data: "3− 4− 5+ 6+", Ground: "7 8" });
    expect(Object.values(said("jaud")).join(" ").split(" ")).not.toContain("8");
  });

  it("has no pin map for a header without named pins", () => {
    expect(pinGroups(item("jusb-31"))).toEqual([]);
  });

  it("says when the names are the maker's layout, or only what most boards do", () => {
    const fp = (manufacturer: string, product: string) => {
      const it = resolveBuild({ board: { manufacturer, product } }).board.items.find((i) => i.kind === "front-panel")!;
      return pinNote(it, pinGroups(it));
    };
    expect(fp("ASRock", "H670M Pro RS")).toMatch(/^ASRock's layout for this header\. Seen from above\. Pin 1 is square\. On an LED plug, \+ is the colored wire\.$/);
    expect(fp("Biostar", "B650MT")).toMatch(/^The layout most boards use\. Check your board's manual before you plug in\./);
    expect(pinNote(item("jusb1"), pinGroups(item("jusb1")))).toBe("Seen from above. Pin 1 is square. The plug's blocked hole goes over the missing pin.");
  });
});
