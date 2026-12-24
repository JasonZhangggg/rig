// What a screen's page draws from its own lists: the rates side by side, the refresh band, the cable and the colors.
import { describe, expect, it } from "vitest";
import { cableTry, colorSpaces, inBand, insideOf, motionRates, pageColor, pictureTakes, rateBand, spectrum, type UnitFacts } from "../src";
import { gamingScreen, tv } from "./fixtures/units/display";

const at = (u: UnitFacts, more: UnitFacts["facts"]): UnitFacts => ({ ...u, facts: { ...u.facts, ...more } });

describe("the motion test's rates", () => {
  it("are the one now and two slower ones the screen has", () => expect(motionRates(gamingScreen)).toEqual([165, 120, 60]));
  it("lead with what it could do where it runs slower", () => expect(motionRates(at(gamingScreen, { "display.refresh": 60 }))).toEqual([165, 60]));
  it("give a 60 Hz screen 30 to compare with", () => expect(motionRates(at(gamingScreen, { "display.refresh": 60, "display.refreshMax": 60 }))).toEqual([60, 30]));
});

describe("the refresh band", () => {
  const b = rateBand(gamingScreen)!;
  it("is the screen's own", () => expect(b).toEqual({ low: 60, high: 165, below: true }));
  it("says where a frame rate falls", () => {
    expect(inBand(b, 104)).toMatchObject({ at: "in", hz: 104 });
    expect(inBand(b, 190)).toMatchObject({ at: "past", hz: 165 });
    // 40 frames a second, each shown twice.
    expect(inBand(b, 40)).toEqual({ at: "under", times: 2, hz: 80 });
  });
  it("isn't there without variable refresh", () => expect(rateBand(at(gamingScreen, { "display.adaptive": { why: "unsupported" } }))).toBeUndefined());
});

describe("the cable", () => {
  it("takes what the sheet says for the picture now", () => {
    const t = cableTry(gamingScreen)!;
    expect(t.room).toBe(25.9);
    expect(pictureTakes(gamingScreen, t.now)).toBeCloseTo(21, 1);
    expect(t.rates).toEqual([60, 120, 144, 165]);
    expect(t.sizes.map((s) => s.name)).toEqual(["1440p", "4K"]);
  });
  it("works out a picture the screen doesn't list as VESA does: 4K at 60 is 533.25 MHz", () => {
    expect(pictureTakes(gamingScreen, { w: 3840, h: 2160, hz: 60, bits: 10 })).toBeCloseTo(16, 1);
  });
  it("is left out where the link doesn't say how fast it is", () => expect(cableTry(at(tv, { "display.linkMax": { why: "unsupported" } }))).toBeUndefined());
});

describe("the color map", () => {
  it("holds what most screens show", () => {
    for (const s of ["srgb", "adobe"] as const) for (const p of colorSpaces[s]) expect(insideOf(spectrum, p), `${s} ${p}`).toBe(true);
    expect(insideOf(colorSpaces.srgb, [0.2, 0.7])).toBe(false);
  });
  it("draws sRGB's own red, green and blue as they are", () => {
    expect(colorSpaces.srgb.map((p) => pageColor(p).map((v) => (v > 250 ? 255 : v < 12 ? 0 : v)))).toEqual([[255, 0, 0], [0, 255, 0], [0, 0, 255]]);
  });
});
