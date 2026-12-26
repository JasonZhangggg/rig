// What the processor's page says of now: its state in a few words, how long a burst lasts, and the timings a read is drawn with.
import { describe, expect, it } from "vitest";
import { burstNow, cpuNow, memoryReads, sensorRows, type Reading, type UnitFacts } from "../src";
import { ramUnits } from "../src/demo/units/ram";
import { i79700, r5600x } from "./fixtures/units/cpu";
import { jasonRam } from "./fixtures/units/ram";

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
  it("tells one busy core from light work, and gives AMD's a reason only at a limit it can see", () => {
    expect(says([r("load", "CPU Total", 18), ...loads(96, 8, 9, 5, 7, 6, 8, 5)]).says).toBe("One core does most of it");
    expect(says([r("load", "CPU Total", 18), ...loads(20, 18, 17, 16)]).says).toBe("Light work, 18% load");
    expect(says([r("load", "CPU Total", 99), r("temperature", "Core (Tctl/Tdie)", 70)], r5600x).says).toBe("Working, 99% load");
    expect(says([], r5600x).says).toBeUndefined();
  });
});

describe("how long a burst lasts", () => {
  const limits = { pl1: 65, pl2: 130, tau: "28 s" };
  /** A reading every two seconds, by the second. */
  const watts = (secs: number, at: (s: number) => number) => Array.from({ length: secs / 2 + 1 }, (_, i) => ({ t: i * 2000, v: at(i * 2) }));
  it("is what's left of the room under the long limit, at the short one while it rests", () => {
    // 28 × ln((130 − 22) / (130 − 65)) seconds.
    expect(burstNow(limits, watts(120, () => 22))).toMatchObject({ left: 14, at: 130, draining: false });
  });
  it("drains while it uses more, and is used up when it's back at the long limit", () => {
    // 24 s from rest at 96 W, 12 of them gone.
    expect(burstNow(limits, watts(120, (s) => (s < 110 ? 22 : 96)))).toMatchObject({ left: 12, at: 96, draining: true });
    expect(burstNow(limits, watts(200, (s) => (s < 60 ? 22 : s < 84 ? 96 : 65)))!.left).toBeLessThanOrEqual(1);
  });
  it("isn't guessed at: not from a few readings, without both limits, or when a board lets it run on", () => {
    expect(burstNow(limits, watts(40, () => 22))).toBeNull();
    expect(burstNow({ pl1: 65, tau: "28 s" }, watts(120, () => 22))).toBeNull();
    expect(burstNow({ pl1: 4095, pl2: 4096, tau: "28 s" }, watts(120, () => 22))).toBeNull();
    expect(burstNow({ pl1: 125, pl2: 125, tau: "28 s" }, watts(120, () => 22))).toBeNull();
    // It still draws 110 W long after its budget should be gone.
    expect(burstNow(limits, watts(200, (s) => (s < 20 ? 22 : 110)))).toBeNull();
    // Held to its long limit though the sum says there's time left.
    expect(burstNow(limits, watts(120, (s) => (s < 110 ? 22 : 64)), true)).toBeNull();
  });
});

describe("the timings a read is drawn with", () => {
  const change = (units: UnitFacts[], facts: UnitFacts["facts"]) => units.map((u, i) => (i ? u : { ...u, facts: { ...u.facts, ...facts } }));
  it("are the profile's in use, by its name, beside the standard speed it has without one", () => {
    const m = memoryReads(jasonRam)!;
    expect([m.now.profile, m.now.timings.mts, m.now.timings.cl, m.slower]).toEqual(["XMP 1", 3000, 15, false]);
    expect(m.others.map((o) => [o.profile, o.timings.mts])).toEqual([["JEDEC", 2133]]);
    // A kit with both kinds of profile runs one of them, and lists the other.
    expect(memoryReads(ramUnits("atlas"))!.others.map((o) => o.profile)).toEqual(["JEDEC", "XMP 1"]);
  });
  it("turn round when the profile is off, and are nothing where the sticks can't be read", () => {
    const off = memoryReads(change(ramUnits("atlas"), { "ram.speed": 4800, "ram.profile": "Standard speed, DDR5-4800. EXPO 1 is DDR5-6000", "ram.timings": "40-40-40-77" }))!;
    expect([off.now.profile, off.slower, off.others[0].profile]).toEqual(["JEDEC", true, "EXPO 1"]);
    expect(memoryReads(ramUnits("pebble"))).toBeNull();
    expect(memoryReads(change(jasonRam, { "ram.timings": { why: "pawnio" } }))).toBeNull();
  });
});
