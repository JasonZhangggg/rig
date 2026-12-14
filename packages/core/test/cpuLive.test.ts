import { describe, expect, it } from "vitest";
import { cpuLive, type Reading } from "../src";

const r = (name: string, type: Reading["type"], value: number): Reading => ({ id: name, part: "cpu", name, type, value });
/** Four cores busy as given, each with a clock, and threads where asked. */
const cores = (loads: number[], threads = false) => loads.flatMap((l, i) => [
  ...(threads ? [r(`CPU Core #${i + 1} Thread #1`, "load", l + 4), r(`CPU Core #${i + 1} Thread #2`, "load", l - 4)] : [r(`CPU Core #${i + 1}`, "load", l)]),
  r(`Core #${i + 1}`, "clock", 4800 - i * 10),
]);

describe("the processor as it runs now", () => {
  it("gives each core's load and clock, the fastest clock now and the base speed", () => {
    const live = cpuLive([...cores([64.4, 20, 10, 5], true), r("CPU Core Max", "load", 64), r("Core (Tctl/Tdie)", "temperature", 70)], { baseMhz: 5050 });
    expect(live.cores[0]).toEqual({ label: "Core 1", short: "1", load: 64, mhz: 4800 });
    expect(live.cores).toHaveLength(4);
    expect([live.mhz, live.baseMhz]).toEqual([4800, 5050]);
  });

  it("reads each core's temperature on chips that report one, and names hybrid cores apart", () => {
    const live = cpuLive([r("P-Core #1", "load", 50), r("P-Core #1", "temperature", 71.6), r("E-Core #1", "load", 10)]);
    expect(live.cores.map((c) => [c.short, c.load, c.temp])).toEqual([["P1", 50, 72], ["E1", 10, undefined]]);
  });

  it("says when one core does most of the work, or every core is busy, and nothing in between", () => {
    expect(cpuLive(cores([95, 20, 12, 8])).spread).toMatch(/^One core does most of the work/);
    expect(cpuLive(cores([99, 92, 90, 88])).spread).toMatch(/^Every core is busy/);
    expect(cpuLive(cores([60, 50, 40, 30])).spread).toBeUndefined();
    // Too few cores to say anything about how the work is spread.
    expect(cpuLive(cores([95, 5])).spread).toBeUndefined();
  });

  it("is empty when the processor reports nothing per core", () => {
    expect(cpuLive([r("CPU Total", "load", 30)])).toEqual({ cores: [] });
  });
});
