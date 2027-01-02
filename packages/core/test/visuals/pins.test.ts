// Which pin is which on a small header, by the names people call the case's wires.
import { describe, expect, it } from "vitest";
import { buildVisual, cleanVisuals, pcBoard, type PC, type PinsVisual, type VisualData } from "../../src";
import { pcData } from "./pc";

const on = async (maker?: string, model?: string, more: Partial<PC> = {}): Promise<VisualData> => {
  const d = await pcData(), view = { ...d.view, ...(maker ? { parts: { ...d.view.parts, motherboard: { ...d.view.parts!.motherboard, maker, model } } } : {}), ...more };
  return { ...d, view, board: () => pcBoard(view) };
};
const build = async (place: string | undefined, d: VisualData) => buildVisual({ what: "pins", ...(place ? { place } : {}) }, d);
async function shown(place: string | undefined, d: VisualData) { const b = await build(place, d); if ("none" in b) throw new Error(b.none); return b.visual as PinsVisual; }
const why = async (place: string | undefined, d: VisualData) => { const b = await build(place, d); return "none" in b ? b.none : "drew something"; };
const marked = (v: PinsVisual) => v.pins.filter((p) => p.lit).map((p) => [p.n, p.name]);

describe("a header's pins", () => {
  it("marks the power button's two pins among the rest", async () => {
    const v = await shown("power button", await on());
    expect(v).toMatchObject({ title: "Front panel header", sub: "JFP1 on the MSI MAG B650 TOMAHAWK WIFI", cols: 5, rows: 2 });
    expect(marked(v)).toEqual([[6, "Power button"], [8, "Power button"]]);
    // The header lies along the bottom edge, so its even pins are the top row as the board sits.
    expect(v.pins.map((p) => p.n)).toEqual([2, 4, 6, 8, 10, 1, 3, 5, 7, 9]);
    expect(v.pins.find((p) => p.n === 10)).toEqual({ n: 10, name: null, gone: true });
    expect(cleanVisuals([{ at: 0, visual: v }])).toHaveLength(1);
  });

  it.each([["power light", "Power light +"], ["hard drive light", "Drive light +"], ["reset button", "Reset button"], ["speaker", "Speaker +"]])("marks the %s", async (place, name) => {
    expect(marked(await shown(place, await on())).map(([, n]) => n)).toContain(name);
  });

  it("names every pin with none marked when asked about the whole header", async () => {
    expect(marked(await shown(undefined, await on()))).toEqual([]);
    expect((await shown("CPU_FAN", await on())).pins.map((p) => p.name)).toEqual(["Ground", "+12V", "Speed", "PWM"]);
  });

  it("says to check the manual when it's only the layout most boards use", async () => {
    expect((await shown("power button", await on("Acme", "B900 THING"))).note).toMatch(/^This is the layout most boards use\. Check your board's manual/);
  });

  it("never guesses the pins of a maker who wires it its own way", async () => {
    expect(await why("power button", await on("ASUSTeK COMPUTER INC.", "PRIME B900-PLUS"))).toMatch(/^ASUS wires this header its own way, so Rig can't say which pin is which\./);
  });

  it("says when there's nothing to match up, no such header, or a laptop", async () => {
    expect(await why("usb 3 header", await on())).toMatch(/only goes in one way round/);
    expect(await why("warp drive", await on())).toBe("Rig doesn't have the pins of warp drive on this board.");
    expect(await why("power button", await on(undefined, undefined, { kind: "laptop" }))).toMatch(/no drawing of a laptop's board/);
  });
});
