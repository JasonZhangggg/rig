import { describe, expect, it } from "vitest";
import { ratedLatency } from "../src";

describe("a memory kit's part number", () => {
  it("gives its rated latency, where the maker writes it", () => {
    expect([ratedLatency("CMK32GX5M2B6000C30"), ratedLatency("F5-6000J3038F16G"), ratedLatency("F4-3600C16-8GTZNC"), ratedLatency("KF560C36BBE-16"), ratedLatency("BL2K16G36C16U4B"), ratedLatency("TF3D416G3200HC16F01")])
      .toEqual([30, 30, 16, 36, 16, 16]);
    expect(ratedLatency("M425R2GA3BB0-CQKOD")).toBeNull();
  });
});
