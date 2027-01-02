// What the processor's page says of now: its state in a few words.
import { describe, expect, it } from "vitest";
import { cpuNow, sensorRows, slowsAt, type Reading, type UnitFacts } from "../src";
import { i79700, r5600x } from "./fixtures/units/cpu";

const r = (type: Reading["type"], name: string, value: number, text?: string): Reading => ({ id: `${type} ${name}`, part: "cpu", type, name, value, min: value, max: value, ...(text ? { text } : {}) });
const loads = (...v: number[]) => v.map((x, i) => r("load", `CPU Core #${i + 1}`, x));
const says = (readings: Reading[], unit: UnitFacts = i79700, o = {}) => cpuNow(unit, sensorRows("cpu", unit.name, readings), o);

describe("the processor's line", () => {
  it("says what holds it back only while there's work, and which limit it stands at", () => {
    const busy = (watts: number, why: string) => says([r("load", "CPU Total", 70), r("power", "CPU Package", watts), r("temperature", "CPU Package", 99), r("state", "CPU Limit Reasons", 1024, why)]);
    expect(busy(64.8, "Power limit").says).toBe("Power limited, 65 of 65 W");
    expect(busy(128, "Power limit").says).toBe("Power limited, 128 of 130 W");
    expect(busy(90, "Power limit").says).toBe("Power limited");
    expect(busy(64.8, "None").says).toBe("Working, 70% load");
    expect(busy(64.8, "Temperature limit, Power limit")).toMatchObject({ says: "Heat limited", hold: { place: "heat", look: true } });
    // At rest the same bit means nothing.
    const rest = says([r("load", "CPU Total", 6), r("power", "CPU Package", 22), r("state", "CPU Limit Reasons", 1024, "Power limit")]);
    expect([rest.says, rest.hold]).toEqual(["Resting", undefined]);
  });
  it("says a board that slows it down at any load, and nothing to look at when it's built to run at its limit", () => {
    expect(says([r("load", "CPU Total", 20), r("state", "CPU Limit Reasons", 4, "Told to slow down by the board (PROCHOT)")])).toMatchObject({ says: "Slowed down by the board", hold: { look: true } });
    expect(says([r("load", "CPU Total", 95), r("state", "CPU Limit Reasons", 1, "Temperature limit")], i79700, { asBuilt: true }).hold).toEqual({ place: "heat" });
  });
  it("counts heat from where this PC is set to slow it down, not the chip's own limit", () => {
    const laptop: UnitFacts = { ...r5600x, facts: { "cpu.tjmax": 110, "cpu.tjOffset": "10° lower: it slows down at 100°C" } };
    expect([slowsAt(laptop), slowsAt(i79700)]).toEqual([100, 100]);
    expect(says([r("load", "CPU Total", 90), r("temperature", "CPU Package", 99)], laptop).says).toBe("Heat limited");
  });
  it("tells one busy core from light work, and gives AMD's a reason only at a limit it can see", () => {
    expect(says([r("load", "CPU Total", 18), ...loads(96, 8, 9, 5, 7, 6, 8, 5)]).says).toBe("One core does most of it");
    expect(says([r("load", "CPU Total", 18), ...loads(20, 18, 17, 16)]).says).toBe("Light work, 18% load");
    expect(says([r("load", "CPU Total", 99), r("temperature", "Core (Tctl/Tdie)", 70)], r5600x).says).toBe("Working, 99% load");
    expect(says([], r5600x).says).toBeUndefined();
  });
});
