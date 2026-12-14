// Who made a memory stick, as people know them: Windows often gives a JEDEC code, "Unknown" or nothing.
import { describe, expect, it } from "vitest";
import { buildPC, memoryMaker, type Inventory } from "../src";
import atlas from "../src/demo/fixtures/atlas.inventory.json";

describe("a memory stick's maker on screen", () => {
  it("keeps a maker Windows names", () => {
    expect(memoryMaker({ manufacturer: "Corsair", partNumber: "CMK32GX5M2B6000C30" })).toBe("Corsair");
    expect(memoryMaker({ manufacturer: "Kingston" })).toBe("Kingston");
  });

  it("turns a JEDEC code into the maker's name", () => {
    expect(memoryMaker({ manufacturer: "04CD" })).toBe("G.Skill");
    expect(memoryMaker({ manufacturer: "029E" })).toBe("Corsair");
    expect(memoryMaker({ manufacturer: "CE00000000000000" })).toBe("Samsung");
    expect(memoryMaker({ manufacturer: "80AD" })).toBe("SK hynix");
  });

  it("reads the maker from the part number when Windows doesn't say", () => {
    expect(memoryMaker({ manufacturer: null, partNumber: "CMK32GX4M2E3200C16" })).toBe("Corsair");
    expect(memoryMaker({ manufacturer: "Unknown", partNumber: "F5-6000J3038F16G" })).toBe("G.Skill");
    expect(memoryMaker({ partNumber: "KF560C36-16" })).toBe("Kingston");
    expect(memoryMaker({ partNumber: "BL16G32C16U4B.M8FE1" })).toBe("Crucial");
    expect(memoryMaker({ manufacturer: "0000", partNumber: "M378A2K43EB1-CWE" })).toBe("Samsung");
  });

  it("says nothing rather than guess", () => {
    expect(memoryMaker({ manufacturer: "Unknown", partNumber: "XYZ123" })).toBeUndefined();
    expect(memoryMaker({})).toBeUndefined();
  });

  it("puts the maker in the memory's name and on the board's sticks when Windows only gave a code", () => {
    const inv = structuredClone(atlas) as unknown as Inventory;
    inv.memory.modules = inv.memory.modules.map((x) => ({ ...x, manufacturer: "04CD", partNumber: "F5-6000J3038F16G" }));
    const pc = buildPC(inv, null, null);
    expect(pc.parts?.ram?.name).toBe("2 × 16 GB G.Skill");
    expect(pc.board?.memory.map((x) => x.maker)).toEqual(["G.Skill", "G.Skill"]);
  });
});
