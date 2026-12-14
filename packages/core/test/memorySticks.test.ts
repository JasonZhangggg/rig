import { describe, expect, it } from "vitest";
import { memorySticks, ratedLatency, resolveBuild, type BoardFacts } from "../src";

const board = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board!;
const kit = "CMK32GX5M2B6000C30";
const facts = (memory: BoardFacts["memory"]): BoardFacts => ({ memory, drives: [] } as unknown as BoardFacts);

describe("the memory sticks", () => {
  it("reads a kit's rated latency from its part number, where the maker writes it", () => {
    expect([ratedLatency(kit), ratedLatency("F5-6000J3038F16G"), ratedLatency("F4-3600C16-8GTZNC"), ratedLatency("KF560C36BBE-16"), ratedLatency("BL2K16G36C16U4B"), ratedLatency("TF3D416G3200HC16F01")])
      .toEqual([30, 30, 16, 36, 16, 16]);
    expect(ratedLatency("M425R2GA3BB0-CQKOD")).toBeNull();
  });

  it("puts each stick in its slot with its speed against its kit's and its latency", () => {
    const { sticks, guessed } = memorySticks(board, facts([{ slot: "DIMM_A2", gb: 16, mts: 6000, maker: "Corsair", partNumber: kit }, { slot: "DIMM_B2", gb: 16, mts: 6000, maker: "Corsair", partNumber: kit }]));
    expect(guessed).toBe(false);
    expect(sticks.map((s) => [s.slot, s.gb, s.mts, s.ratedMts, s.cl, s.slow])).toEqual([["A2", 16, 6000, 6000, 30, false], ["B2", 16, 6000, 6000, 30, false]]);
    expect(sticks[0].slotId).toBeTruthy();
  });

  it("marks a stick running below its kit's speed, and counts a board that reports half the rate as full speed", () => {
    expect(memorySticks(board, facts([{ slot: "DIMM_A2", gb: 16, mts: 4800, partNumber: kit }])).sticks[0]).toMatchObject({ mts: 4800, ratedMts: 6000, slow: true });
    expect(memorySticks(board, facts([{ slot: "DIMM_A2", gb: 16, mts: 3000, partNumber: kit }])).sticks[0]).toMatchObject({ mts: 6000, slow: false });
  });

  it("lists the sticks as Windows names them when Rig doesn't know the board", () => {
    expect(memorySticks(undefined, facts([{ slot: "DIMM_A1", gb: 8, mts: 3200 }])).sticks).toEqual([{ slot: "A1", gb: 8, mts: 3200, slow: false }]);
    expect(memorySticks(undefined, facts([{ slot: "ChannelB-DIMM1", gb: 8, mts: 2400 }])).sticks[0].slot).toBe("B2");
  });
});
