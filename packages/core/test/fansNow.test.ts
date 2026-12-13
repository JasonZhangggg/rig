import { describe, expect, it } from "vitest";
import { fanCurve, fansNow } from "../src/fansNow";
import type { BoardItem } from "../src/build";
import type { HistoryPoint, Reading } from "../src/model";

const fan = (name: string, value: number, max?: number, part = /^gpu/i.test(name) ? "gpu" : "fans"): Reading => ({ id: name, part, name, type: "fan", value, ...(max ? { max } : {}) });
const header = (name: string): BoardItem => ({ id: name.toLowerCase(), name, label: "Fan header", kind: "fan", u: 0, v: 0, w: 4, h: 2 });
const point = (cpu: number, fanRpm: number, i: number): HistoryPoint => ({ t: i, cpu, gpu: null, busy: false, fan: fanRpm, boardFan: fanRpm });
const curveOf = (rpms: Record<number, number>) => Object.entries(rpms).flatMap(([t, r], j) => [0, 1, 2].map((k) => point(Number(t) + k, r, j * 3 + k)));

describe("fansNow", () => {
  it("lists the board's fans by number, then the card's, each on its header where the board names it", () => {
    const now = fansNow([fan("GPU Fan 1", 1900, 3000), fan("Fan #2", 900), fan("CPU Fan", 1100, 2000), fan("GPU Fan 2", 1880), fan("System Fan #1", 0)],
      [header("CPU_FAN1"), header("SYS_FAN1")]);
    expect(now.map((f) => [f.label, f.header, f.rpm, f.card])).toEqual([
      ["Fan 2", undefined, 900, false], ["CPU fan", "CPU_FAN1", 1100, false], ["System Fan #1", "SYS_FAN1", 0, false],
      ["Graphics 1", undefined, 1900, true], ["Graphics 2", undefined, 1880, true],
    ]);
  });

  it("puts no two fans on one header", () => {
    const now = fansNow([fan("CPU Fan", 1100), fan("CPU Fan", 1080)], [header("CPU_FAN1")]);
    expect(now.map((f) => f.header)).toEqual(["CPU_FAN1", undefined]);
  });

  it("knows the card's fans by the part they're filed under, not by name alone", () => {
    const now = fansNow([fan("GPU Fan", 900, undefined, "fans"), fan("Fan 1", 1900, undefined, "gpu")]);
    expect(now.map((f) => [f.label, f.card])).toEqual([["GPU Fan", false], ["Graphics", true]]);
  });
});

describe("fanCurve", () => {
  it("gives the fastest fan's usual speed in each 5° of processor heat", () => {
    const pts = [45, 46, 47, 55, 56, 57, 72, 73, 74].map((t, i) => point(t, t < 50 ? 800 : t < 60 ? 1000 : 1400, i));
    const c = fanCurve(pts)!;
    expect(c.steps).toEqual([{ temp: 47.5, rpm: 800 }, { temp: 57.5, rpm: 1000 }, { temp: 72.5, rpm: 1400 }]);
    expect(c.flat).toBe(false);
  });

  it("says when the fans hardly change with heat, and gives no curve without enough of the day", () => {
    const flat = [45, 46, 47, 55, 56, 57, 65, 66, 67].map((t, i) => point(t, 1200 + (i % 2) * 20, i));
    expect(fanCurve(flat)?.flat).toBe(true);
    expect(fanCurve([point(45, 800, 0), point(60, 1000, 1)])).toBeUndefined();
  });

  it("follows the board's fans only, so the card's fans in a game don't bend it", () => {
    const pts = [45, 46, 47, 55, 56, 57, 72, 73, 74].map((t, i) => ({ ...point(t, 900, i), fan: t > 70 ? 2400 : 900 }));
    expect(fanCurve(pts)?.steps.map((s) => s.rpm)).toEqual([900, 900, 900]);
    expect(fanCurve(pts.map(({ boardFan: _, ...p }) => p))).toBeUndefined();
  });

  it("calls a fan that slows or peaks in the middle anything but flat, and names the peak", () => {
    const falling = fanCurve(curveOf({ 45: 1400, 55: 1100, 65: 800 }))!;
    expect(falling.flat).toBe(false);
    expect(falling.peak).toBeUndefined();
    const hump = fanCurve(curveOf({ 45: 900, 55: 1500, 65: 900 }))!;
    expect(hump.flat).toBe(false);
    expect(hump.peak).toEqual({ temp: 57.5, rpm: 1500 });
    // A fan that speeds up and then holds has no peak: its top is where it ends.
    expect(fanCurve(curveOf({ 45: 900, 55: 1215, 65: 1215 }))!.peak).toBeUndefined();
  });
});
