// The 3D view draws a case, power supply and cooler whether or not Rig can see them. Screens say which are typical ones.
import { describe, expect, it } from "vitest";
import { buildPC, typicalParts, typicalPartsLine, type Snapshot } from "../src";
import { fixtures } from "../src/demo";

const quiet: Snapshot = { at: 0, elevated: true, sensors: [] };
const pcOf = (name: "atlas" | "pebble", snap: Snapshot = quiet) => buildPC(structuredClone(fixtures[name].inv), snap, null);

describe("typical parts in the 3D view", () => {
  it("names the case, its fans, the power supply, the cooler and a card Rig can't name on a desktop", () => {
    const parts = typicalParts(pcOf("atlas"));
    expect(parts).toEqual(["case", "case fans", "power supply", "cooler", "graphics card"]);
    expect(typicalPartsLine(parts)).toBe("The case, case fans, power supply, cooler and graphics card are typical ones. Rig can't see them.");
  });

  it("leaves out the card once the person picks it, and names a board drawn without its layout", () => {
    const picked = { ...pcOf("atlas"), picks: { gpu: "msi-ventus2x-4070s-oc" } };
    expect(typicalParts(picked)).not.toContain("graphics card");
    const unknownBoard = pcOf("atlas");
    unknownBoard.parts!.motherboard = { ...unknownBoard.parts!.motherboard, model: "PRIME B650M-A II" };
    expect(typicalParts(unknownBoard)).toContain("motherboard layout");
  });

  it("leaves out a cooler its own sensors name, or one the person picked", () => {
    const aio: Snapshot = { at: 0, elevated: true, sensors: [{ id: "/nzxt/0/fan/0", hw: "cooler", hwName: "NZXT Kraken X63", type: "fan", name: "Pump", value: 2400, min: null, max: 2400 }] };
    expect(typicalParts(pcOf("atlas", aio))).not.toContain("cooler");
    expect(typicalParts({ ...pcOf("atlas"), picks: { cooler: "noctua-nh-d15" } })).toEqual(["case", "case fans", "power supply", "graphics card"]);
  });

  it("says nothing on a laptop, which is drawn from its own size", () => {
    expect(typicalParts(pcOf("pebble"))).toEqual([]);
    expect(typicalPartsLine([])).toBeNull();
  });
});
