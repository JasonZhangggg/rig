// What a card's page says it's doing, and what holds it back.
import { describe, expect, it } from "vitest";
import { gpuNow, sensorRows, type Reading, type UnitFacts } from "../src";
import { rtx3070, rx6700xt } from "./fixtures/units/gpu";

const reading = (type: Reading["type"], name: string, value: number, text?: string): Reading => ({ id: `${type} ${name}`, part: "gpu", type, name, value, min: value, max: value, ...(text ? { text } : {}) });
const now = (unit: UnitFacts, o: { load: number; temp?: number; watts?: number; why?: string; asleep?: boolean }) => gpuNow(unit, sensorRows("gpu", unit.name, [
  reading("load", "GPU Core", o.load), reading("temperature", "GPU Core", o.temp ?? 60), reading("power", "GPU Package", o.watts ?? 100), ...(o.why ? [reading("state", "PerfCap Reason", 1, o.why)] : []),
]), { asleep: o.asleep });

describe("what holds an NVIDIA card back, by its driver's word", () => {
  it.each([
    ["Idle", 3, "Resting", undefined], ["Reliability voltage", 4, "Resting", undefined],
    ["Power limit", 98, "Power limited, 216 of 220 W", "power"], ["Power limit, Reliability voltage", 98, "Power limited, 216 of 220 W", "power"],
    ["Reliability voltage", 97, "Voltage limited", "chip"], ["Temperature limit, Power limit", 99, "Heat limited, 60°C", "cooling"],
    ["None", 62, "Working, 62% load", undefined], ["None", 20, "Light work, 20% load", undefined],
    ["The power supply's own warning (power brake)", 30, "Slowed by the power supply", "power"],
  ])("%s at %i% load", (why, load, says, place) => {
    const n = now(rtx3070, { load, why, watts: 216 });
    expect([n.says, n.hold?.place]).toEqual([says, place]);
  });
  it("marks heat and faults as worth fixing, and a power limit as normal", () => {
    expect(now(rtx3070, { load: 98, why: "Temperature limit" }).hold?.look).toBe(true);
    expect(now(rtx3070, { load: 98, why: "Power limit" }).hold?.look).toBeUndefined();
  });
});

describe("an AMD card, whose driver doesn't say", () => {
  it("says power only when the watts are at the limit", () => {
    const unit: UnitFacts = { ...rx6700xt, facts: { ...rx6700xt.facts, "gpu.limit.power": 186 } };
    expect(now(unit, { load: 99, watts: 184 }).says).toBe("Power limited, 184 of 186 W");
    expect(now(unit, { load: 99, watts: 150 })).toMatchObject({ says: "Working, 99% load" });
    expect(now(unit, { load: 99, watts: 150 }).hold).toBeUndefined();
  });
  it("calls the model's published watts rated, and holds nothing against them", () => {
    const facts = Object.fromEntries(Object.entries(rx6700xt.facts).filter(([id]) => !id.startsWith("gpu.limit.power")));
    const n = now({ ...rx6700xt, facts }, { load: 99, watts: 240 });
    expect(n).toMatchObject({ rated: 230, says: "Working, 99% load" });
    expect(n.limit).toBeUndefined();
  });
  it("says heat when it stands at its own limit", () => {
    expect(gpuNow(rx6700xt, sensorRows("gpu", rx6700xt.name, [reading("load", "GPU Core", 99), reading("temperature", "GPU Core", 109)]), { limit: 110 }).says).toBe("Heat limited, 109°C");
  });
});

it("says a sleeping chip is asleep, with no readings of it", () => {
  expect(now(rtx3070, { load: 0, asleep: true })).toEqual({ fans: [], plugs: [], says: "Asleep" });
});
it("shows the hot spot when that's the only temperature", () => {
  expect(gpuNow(rx6700xt, sensorRows("gpu", rx6700xt.name, [reading("temperature", "GPU Hot Spot", 88)]))).toMatchObject({ temp: 88, spot: true });
});
