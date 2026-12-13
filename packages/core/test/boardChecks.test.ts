import { describe, expect, it } from "vitest";
import { boardChecks, resolveBuild, slowMemory, type BoardFacts } from "../src";

const tomahawk = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board;
const stick = (slot: string | undefined, more: Partial<BoardFacts["memory"][number]> = {}) => ({ slot, gb: 16, mts: 6000, maker: "Corsair", partNumber: "CMK32GX5M2B6000C30", ...more });
const facts = (more: Partial<BoardFacts> = {}): BoardFacts => ({
  memory: [stick("DIMM_A2"), stick("DIMM_B2")], memorySlots: 4, drives: [], gpu: "NVIDIA GeForce RTX 4070 SUPER", fans: [], ...more,
});
const keys = (f: BoardFacts, cpu?: string) => boardChecks(tomahawk, f, cpu).map((c) => c.key);
const check = (f: BoardFacts, key: string, cpu?: string) => boardChecks(tomahawk, f, cpu).find((c) => c.key === key)!;

describe("whether the board's parts run at full speed", () => {
  it("finds nothing to say about two sticks at their rated speed in A2 and B2", () => {
    expect(keys(facts())).toEqual([]);
  });

  it("says when memory runs below its kit's speed, with the BIOS word for the processor's maker", () => {
    const slow = facts({ memory: [stick("DIMM_A2", { mts: 4800 }), stick("DIMM_B2", { mts: 4800 })] });
    const c = check(slow, "mem-speed", "AMD Ryzen 7 7800X3D 8-Core Processor");
    expect(c.title).toBe("Runs at 4800 MT/s");
    expect(c.says).toBe("This kit is made for 6000 MT/s. Turning on EXPO in the BIOS lets it run at full speed.");
    expect(c.items).toEqual(["dimm-1", "dimm-3"]);
    expect(check(slow, "mem-speed", "Intel(R) Core(TM) i7-14700K").says).toMatch(/Turning on XMP/);
    expect(check(slow, "mem-speed").says).toMatch(/Turning on XMP or EXPO/);
  });

  it("agrees with the health check on what counts as slow, a board that reports the clock included", () => {
    const halfClock = facts({ memory: [stick("DIMM_A2", { mts: 3000 }), stick("DIMM_B2", { mts: 3000 })] });
    expect(keys(halfClock)).toEqual([]);
    const inv = { memory: { totalMb: 32768, modules: [{ capacityMb: 16384, speedMhz: 4800, partNumber: "CMK32GX5M2B6000C30" }] } };
    expect(slowMemory(inv as Parameters<typeof slowMemory>[0])).toEqual({ rated: 6000, running: 4800 });
  });

  it("points a single stick at the slot a second one goes in", () => {
    const c = check(facts({ memory: [stick("DIMM_A2")] }), "mem-single");
    expect(c.says).toBe("With one stick, the processor reads memory at half the speed it could. A matching second stick in B2 fixes that.");
    expect(c.items).toEqual(["dimm-1", "dimm-3"]);
  });

  it("says when both sticks share a channel, and where to move one", () => {
    const c = check(facts({ memory: [stick("DIMM_A1"), stick("DIMM_A2")] }), "mem-channel");
    expect(c.says).toBe("A1 and A2 share channel A, so memory runs at half the speed it could. Moving the stick in A1 to B2 puts one on each channel.");
    expect(c.items).toContain("dimm-3");
  });

  it("notes two sticks in A1 and B1, the slots boards fill last", () => {
    expect(keys(facts({ memory: [stick("DIMM_A1"), stick("DIMM_B1")] }))).toEqual(["mem-slots"]);
  });

  it("says nothing about channels when Windows didn't name the slots", () => {
    expect(keys(facts({ memory: [stick(undefined), stick("Controller0")] }))).toEqual([]);
  });

  it("says when the graphics card runs on fewer lanes than it can use", () => {
    const c = check(facts({ gpuLink: { lanes: 8, maxLanes: 16, gen: 1, maxGen: 4 } }), "gpu-lanes");
    expect(c.title).toBe("Running at x8");
    expect(c.items).toEqual(["pcie1"]);
    expect(c.says).toMatch(/^The graphics card can use 16 lanes but runs on 8\./);
    // A card at rest drops its generation, not its lanes: that's no finding. Nor is a card made for 8 lanes.
    expect(keys(facts({ gpuLink: { lanes: 16, maxLanes: 16, gen: 1, maxGen: 4 } }))).toEqual([]);
    expect(keys(facts({ gpuLink: { lanes: 8, maxLanes: 8 } }))).toEqual([]);
    expect(keys(facts({ gpu: undefined, gpuLink: { lanes: 8, maxLanes: 16 } }))).toEqual([]);
  });
});
