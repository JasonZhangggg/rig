import { describe, expect, it } from "vitest";
import { fanAt, fanHeat } from "../src/fanHeat";
import type { RecordingSample, SensorRef } from "../src/recordings";

const sensors: SensorRef[] = [
  { id: "/lpc/x/0/fan/1", hw: "board", hwName: "Chip", type: "fan", name: "Fan #2" }, { id: "/lpc/x/0/control/1", hw: "board", hwName: "Chip", type: "control", name: "Fan #2" },
  { id: "/gpu/fan/1", hw: "gpu", hwName: "Card", type: "fan", name: "GPU Fan 1" },
];
const at = (cpu: number, rpm: number, duty: number | null, more: Partial<RecordingSample> = {}): RecordingSample => ({ t: 0, cpu, gpu: cpu + 10, all: [rpm, duty, rpm * 2], ...more });
const day = (list: RecordingSample[]) => ({ samples: list, sensors });
const steps = [[40, 700, 30], [50, 900, 40], [60, 1200, 60]].flatMap(([t, r, d]) => [0, 1, 2].map((k) => at(t + k, r + k * 10, d, t === 60 ? { game: "Hades" } : {})));

describe("how a fan answered heat", () => {
  it("gives its usual speed and setting at each 5° of the part it cools, and where games sat", () => {
    const f = fanHeat([day(steps)], "/lpc/x/0/fan/1", false)!;
    expect(f.line).toEqual([{ temp: 41, rpm: 710, duty: 30 }, { temp: 51, rpm: 910, duty: 40 }, { temp: 61, rpm: 1210, duty: 60 }]);
    expect(f).toMatchObject({ heat: "cpu", game: { low: 60, high: 62, rpm: 1210 }, most: 1220, rests: false });
    // The card's own fan goes by the card's heat, and has no setting here.
    expect(fanHeat([day(steps)], "/gpu/fan/1", true)!.line[0]).toEqual({ temp: 51, rpm: 1420 });
  });
  it("draws nothing it didn't see: no log of the fan, or under three bands of heat", () => {
    expect(fanHeat([day(steps)], "/lpc/x/0/fan/9", false)).toBeUndefined();
    expect(fanHeat([day(steps.slice(0, 6))], "/lpc/x/0/fan/1", false)).toBeUndefined();
  });
  it("knows a fan that stops at rest from one that never has", () => {
    const rest = [...steps, at(41, 0, 0), at(41, 0, 0), at(52, 900, 40)];
    expect(fanHeat([day(rest)], "/lpc/x/0/fan/1", false)!.rests).toBe(true);
    // Stopped and not back yet says nothing of what's usual.
    expect(fanHeat([day([...steps, at(41, 0, 0)])], "/lpc/x/0/fan/1", false)!.rests).toBe(false);
  });
  it("reads between two steps, and holds at the ends of what was seen", () => {
    const { line } = fanHeat([day(steps)], "/lpc/x/0/fan/1", false)!;
    expect(fanAt(line, 46)).toEqual({ temp: 46, rpm: 810, duty: 35 });
    expect(fanAt(line, 90)).toEqual({ temp: 90, rpm: 1210, duty: 60 });
    expect(fanAt(line, 20)).toEqual({ temp: 20, rpm: 710, duty: 30 });
  });
});
