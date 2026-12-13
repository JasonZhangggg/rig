import { describe, expect, it } from "vitest";
import { boardHeat, resolveBuild, type Reading } from "../src";

const tomahawk = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board;
const typical = resolveBuild({}).board;
const temp = (name: string, value: number | null, part = "motherboard"): Reading => ({ id: name, part, name, type: "temperature", value });
const live = [temp("CPU", 61), temp("VRM MOS", 72.4), temp("PCH", 48), temp("System", 33), temp("Package", 80, "cpu")];

describe("where the motherboard runs warm", () => {
  it("reads the socket, the power delivery and the chipset, each under its own heatsink", () => {
    const spots = boardHeat(tomahawk, live);
    expect(spots.map((s) => [s.short, s.temp])).toEqual([["Socket", 61], ["Power", 72], ["Chipset", 48]]);
    expect(spots.find((s) => s.key === "power")?.items).toEqual(["vrm-top", "vrm-left"]);
    expect(spots.find((s) => s.key === "socket")?.items).toEqual(["socket"]);
    expect(spots.find((s) => s.key === "chipset")?.items).toEqual(["chipset"]);
  });

  it("leaves out a spot the board has no sensor for", () => {
    expect(boardHeat(tomahawk, [temp("CPU", 55)]).map((s) => s.key)).toEqual(["socket"]);
    expect(boardHeat(tomahawk, [temp("VRM MOS", null)])).toEqual([]);
  });

  it("reads the socket against the processor's own limit when it's known", () => {
    expect(boardHeat(tomahawk, live, 89)[0].limit).toBe(89);
    expect(boardHeat(tomahawk, live)[0].limit).toBe(95);
  });

  it("finds the heatsinks on a typical board too", () => {
    expect(boardHeat(typical, live).find((s) => s.key === "power")?.items.length).toBeGreaterThan(0);
  });

  it("doesn't take the processor's own sensors for the board's", () => {
    expect(boardHeat(tomahawk, [temp("CPU", 70, "cpu")])).toEqual([]);
  });
});
