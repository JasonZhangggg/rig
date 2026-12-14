// The 3D view draws a case, power supply and cooler whether or not Rig can see them. Screens say which are typical ones.
import { describe, expect, it } from "vitest";
import { buildPC, typicalParts, typicalPartsLine, type Snapshot } from "../src";
import { fixtures } from "../src/demo";

const quiet: Snapshot = { at: 0, elevated: true, sensors: [] };
const pcOf = (name: "atlas" | "pebble", snap: Snapshot = quiet) => buildPC(structuredClone(fixtures[name].inv), snap, null);

describe("typical parts in the 3D view", () => {
  it("names the case, its fans, the power supply and the cooler on a desktop whose cooler Rig can't see", () => {
    const parts = typicalParts(pcOf("atlas"));
    expect(parts).toEqual(["case", "case fans", "power supply", "cooler"]);
    expect(typicalPartsLine(parts)).toBe("The case, case fans, power supply and cooler are typical ones. Rig can't see them.");
  });

  it("leaves out a cooler its own sensors name, or one the person picked", () => {
    const aio: Snapshot = { at: 0, elevated: true, sensors: [{ id: "/nzxt/0/fan/0", hw: "cooler", hwName: "NZXT Kraken X63", type: "fan", name: "Pump", value: 2400, min: null, max: 2400 }] };
    expect(typicalParts(pcOf("atlas", aio))).not.toContain("cooler");
    expect(typicalParts({ ...pcOf("atlas"), picks: { cooler: "noctua-nh-d15" } })).toEqual(["case", "case fans", "power supply"]);
  });

  it("says nothing on a laptop, which is drawn from its own size", () => {
    expect(typicalParts(pcOf("pebble"))).toEqual([]);
    expect(typicalPartsLine([])).toBeNull();
  });
});
