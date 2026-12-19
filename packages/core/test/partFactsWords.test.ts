import { describe, expect, it } from "vitest";
import { buildPC, suggestUpgrades, transferRate, type Inventory } from "../src";
import { fixtures } from "../src/demo";

/** The demo desktop with one DDR4-3600 stick on a board that reports the memory clock (1800), and three free slots. */
function halfClock(): Inventory {
  const inv = structuredClone(fixtures.atlas.inv);
  inv.memory = { totalMb: 16384, slotsTotal: 4, modules: [{ manufacturer: "Corsair", partNumber: "CMK16GX4M1D3600C18", capacityMb: 16384, speedMhz: 1800, slot: "A2" }] };
  return inv;
}

describe("a board that reports the memory clock", () => {
  it("shows the speed in MT/s on the specs and in upgrade ideas, as the sticks list does", () => {
    expect(transferRate(1800, "CMK16GX4M1D3600C18")).toBe(3600);
    expect(buildPC(halfClock(), null, null).parts?.ram?.specs).toContainEqual(["Speed", "3600 MT/s"]);
    expect(suggestUpgrades(halfClock()).find((u) => u.part === "Memory")?.title).toBe("Add 3 × 16 GB at 3600 MT/s");
  });

  it("leaves a speed that is its rate alone", () => {
    expect(transferRate(6000, "CMK32GX5M2B6000C30")).toBe(6000);
    expect(transferRate(3000, undefined)).toBe(3000);
  });
});

describe("a laptop battery", () => {
  it("gives its size when new beside what it holds now, so the two agree with the share", () => {
    const inv = structuredClone(fixtures.pebble.inv);
    inv.battery = { ...inv.battery!, designWh: 74.6, fullWh: 66.8 };
    expect(buildPC(inv, null, null).parts?.battery?.specs).toContainEqual(["Capacity now", "66.8 Wh of 74.6 Wh (90%)"]);
  });
});

describe("a fan", () => {
  it("keeps the fastest Rig has seen it spin apart from the scale it's drawn against", () => {
    const snap = { at: 0, elevated: true, game: null, sensors: [{ id: "/lpc/0/fan/0", hw: "board" as const, hwName: "board", type: "fan" as const, name: "Fan #1", value: 900, min: null, max: 1200 }] };
    const fan = buildPC(structuredClone(fixtures.atlas.inv), snap, null).fans![0];
    expect(fan).toMatchObject({ rpm: 900, seen: 1200, max: 2000 });
  });
});
