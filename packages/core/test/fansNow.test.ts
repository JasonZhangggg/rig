import { describe, expect, it } from "vitest";
import { fanCurve, fansNow } from "../src/fansNow";
import type { BoardItem } from "../src/build";
import type { HistoryPoint, Reading } from "../src/model";

const fan = (name: string, value: number, max?: number): Reading => ({ id: name, part: "fans", name, type: "fan", value, ...(max ? { max } : {}) });
const header = (name: string): BoardItem => ({ id: name.toLowerCase(), name, label: "Fan header", kind: "fan", u: 0, v: 0, w: 4, h: 2 });
const point = (cpu: number, fanRpm: number, i: number): HistoryPoint => ({ t: i, cpu, gpu: null, busy: false, fan: fanRpm });

describe("fansNow", () => {
  it("lists the board's fans by number, then the card's, each on its header where the board names it", () => {
    const now = fansNow([fan("GPU Fan 1", 1900, 3000), fan("Fan #2", 900), fan("CPU Fan", 1100, 2000), fan("GPU Fan 2", 1880), fan("System Fan #1", 0)],
      [header("CPU_FAN1"), header("SYS_FAN1")]);
    expect(now.map((f) => [f.label, f.header, f.rpm, f.card])).toEqual([
      ["Fan 2", undefined, 900, false], ["CPU fan", "CPU_FAN1", 1100, false], ["System Fan #1", "SYS_FAN1", 0, false],
      ["Graphics 1", undefined, 1900, true], ["Graphics 2", undefined, 1880, true],
    ]);
    expect(now[1].top).toBe(2000);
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
});
