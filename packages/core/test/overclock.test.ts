import { describe, expect, it } from "vitest";
import { cpuOverclock, gpuOverclock, memoryOverclock, turboSteps, type UnitFacts } from "../src";
import { units as jasons } from "./fixtures/z370";
import { i79700, r5600x } from "./fixtures/units/cpu";
import { rtx3070 } from "./fixtures/units/gpu";
import { jasonRam } from "./fixtures/units/ram";

/** An i7-9700K, sold as 4.9 GHz with one core busy. */
const k = (facts: UnitFacts["facts"] = {}): UnitFacts => ({ ...i79700, name: "Intel Core i7-9700K", facts: { ...i79700.facts, "cpu.brand": "Intel(R) Core(TM) i7-9700K CPU @ 3.60GHz", "cpu.unlocked": "Multiplier unlocked", ...facts } });
const cpu = (u: UnitFacts, ratios: string, bus = 100) => cpuOverclock(u, turboSteps(ratios, bus));

describe("an overclocked processor", () => {
  it("sets its highest boost beside the published one, with both multipliers", () => {
    expect(cpu(k(), "51x with 1 to 8")).toEqual({ stock: 4900, set: 5100, stockTimes: 49, times: 51 });
  });
  it("is one only when it's set over that", () => {
    expect(cpu(k(), "49x with 1, 46x with 2 to 8")).toBeUndefined();
    expect(cpu(k(), "47x with 1 to 8")).toBeUndefined();
  });
  it("keeps the multiplier it came with where only the bus was raised, and isn't one for a bus a hair over", () => {
    expect(cpu(k(), "49x with 1, 46x with 2 to 8", 103)).toMatchObject({ stock: 4900, stockTimes: 49, times: 49 });
    expect(cpu(k(), "49x with 1, 46x with 2 to 8", 100.2)).toBeUndefined();
  });
  it("is never a processor with a locked multiplier", () => {
    expect(cpu(i79700, "47x with 1 core, 46x with 2, 45x with 3 to 4, 43x with 5 to 8")).toBeUndefined();
    expect(cpu(k({ "cpu.unlocked": "Multiplier locked" }), "51x with 1 to 8")).toBeUndefined();
  });
  it("isn't guessed at where no list has its boost, or it has no fixed steps", () => {
    // The PC's own figure for its boost isn't what it was sold with.
    expect(cpu(k({ "cpu.brand": "Intel(R) Core(TM) i7-9999X", "cpu.boostMhz": 4900 }), "51x with 1 to 8")).toBeUndefined();
    expect(cpuOverclock(r5600x, [])).toBeUndefined();
  });
});

describe("an overclocked graphics card", () => {
  const card = (facts: UnitFacts["facts"]): UnitFacts => ({ ...rtx3070, facts: { ...rtx3070.facts, ...facts } });
  it("sets its boost beside the one it came with", () => {
    expect(gpuOverclock(rtx3070)).toBeUndefined();
    expect(gpuOverclock(card({ "gpu.clock.boost": 1825 }))).toEqual({ stock: 1725, set: 1825 });
    expect(gpuOverclock(card({ "gpu.clock.boost": 1600 }))).toBeUndefined();
  });
});

describe("overclocked memory", () => {
  it("runs over its sticks' rating", () => {
    expect(memoryOverclock(jasons)).toEqual({ stock: 2400, set: 2933 });
    expect(memoryOverclock(jasonRam)).toBeUndefined();
  });
});
