import { describe, expect, it } from "vitest";
import { coresBusy, coresMore, coreSensors, coresNow, coresOf, turboSteps, type CoreNow, type Reading } from "../src";
import { cpuUnits } from "../src/demo/units/cpu";
import { i713700k, i79700, r5600x } from "./fixtures/units/cpu";

const r = (id: string, name: string, type: Reading["type"], value: number): Reading => ({ id, part: "cpu", name, type, value });
const names = (cores: CoreNow[]) => cores.map((c) => c.label);

/** An i7-13700K as the sensor library reports it: loads counted straight through, clocks and temperatures by kind of core. */
const hybrid = (): Reading[] => [
  ...Array.from({ length: 24 }, (_, t) => t < 16
    ? r(`/intelcpu/0/load/${t + 2}`, `CPU Core #${(t >> 1) + 1} Thread #${(t & 1) + 1}`, "load", t === 5 ? 80 : t === 4 ? 40 : 2)
    : r(`/intelcpu/0/load/${t + 2}`, `CPU Core #${t - 7}`, "load", t)),
  ...Array.from({ length: 16 }, (_, i) => [
    r(`/intelcpu/0/clock/${i + 1}`, i < 8 ? `P-Core #${i + 1}` : `E-Core #${i - 7}`, "clock", i < 8 ? 5000 + i : 3900 + i),
    r(`/intelcpu/0/temperature/${i + 2}`, i < 8 ? `P-Core #${i + 1}` : `E-Core #${i - 7}`, "temperature", 40 + i),
  ]).flat(),
];

describe("the processor's cores", () => {
  it("names each core by its kind, in the processor's own order", () => {
    expect(names(coresNow(i79700, []))).toEqual(Array.from({ length: 8 }, (_, i) => `Core ${i + 1}`));
    const kinds = (cores: CoreNow[]) => Object.entries(cores.reduce<Record<string, number>>((n, c) => ({ ...n, [c.kind]: (n[c.kind] ?? 0) + 1 }), {}));
    expect(kinds(coresNow(i713700k, []))).toEqual([["P-core", 8], ["E-core", 8]]);
    expect(kinds(coresNow(cpuUnits("pebble")[0], []))).toEqual([["P-core", 6], ["E-core", 8], ["LP E-core", 2]]);
  });

  it("puts each sensor on its own core by the thread it counts, on a mixed processor", () => {
    const at = (label: string) => coresNow(i713700k, hybrid()).find((c) => c.label === label);
    expect(at("P-core 3")).toMatchObject({ load: 60, mhz: 5002, temp: 42 });
    expect(at("E-core 8")).toMatchObject({ load: 23, mhz: 3915, temp: 55 });
  });

  it("gives the rest of each core's sensors a column a kind, and its clock once", () => {
    const n = [1, 2], rs = [
      ...n.flatMap((i) => [r(`l${i}`, `CPU Core #${i}`, "load", 50), r(`t${i}`, `Core #${i}`, "temperature", 60), r(`s${i}`, `Core #${i}`, "clock", 3900), r(`c${i}`, `Core #${i} Clock`, "clock", 3823.4),
        r(`e${i}`, `Core #${i} (Effective)`, "clock", 2300 + i), r(`m${i}`, `Core #${i} Multiplier`, "factor", 39), r(`v${i}`, `Core #${i}`, "voltage", 1.05), r(`d${i}`, `Core #${i} Distance to TjMax`, "temperature", 40)]),
      r("ae", "Cores (Average Effective)", "clock", 2301), r("cv", "CPU Core", "voltage", 1.1),
    ];
    // What it ran at is the clock. The step it's set to is one moment of that, so it's in neither table and still among what they speak for.
    expect(coreSensors(undefined, rs).map((c) => c.clock?.id)).toEqual(["c1", "c2"]);
    const more = coresMore(undefined, rs);
    expect(more.cols).toEqual(["Multiplier", "Effective clock", "Voltage asked for", "Left to its limit"]);
    expect(more.rows[1]).toEqual({ label: "Core 2", of: [["m2"], ["e2"], ["v2"], ["d2"]].map((ids) => ids.map((id) => rs.find((x) => x.id === id))) });
    expect(new Set(more.ids)).toEqual(new Set(["m", "e", "v", "d", "s"].flatMap((k) => n.map((i) => `${k}${i}`))));
    // Without a multiplier, the step has a column.
    expect(coresMore(undefined, rs.filter((x) => x.type !== "factor")).cols[0]).toBe("Set to");
  });

  it("keeps a mixed processor's sensors on their own cores, two threads side by side", () => {
    const more = coresMore(i713700k, [...hybrid(), r("p3", "P-Core #3 (Effective)", "clock", 1), r("e3", "E-Core #3 (Effective)", "clock", 2)]);
    const at = (label: string, col: string) => more.rows.find((x) => x.label === label)!.of[more.cols.indexOf(col)].map((x) => x.value);
    expect(at("P-core 3", "Each thread")).toEqual([40, 80]);
    expect(at("E-core 3", "Each thread")).toEqual([]);
    expect([at("P-core 3", "Effective clock"), at("E-core 3", "Effective clock")]).toEqual([[1], [2]]);
  });

  it("counts a mixed processor's cores once, though its loads and clocks are named apart", () => {
    const cores = coresOf(hybrid());
    expect(cores).toHaveLength(16);
    expect(cores[8]).toMatchObject({ label: "E-core 1", load: { value: 16 }, clock: { value: 3908 } });
    // Where Windows counts an E-core first, the clocks' own numbers say so.
    const turned = [r("/intelcpu/0/load/2", "CPU Core #1", "load", 9), r("/intelcpu/0/load/3", "CPU Core #2", "load", 70), r("/intelcpu/0/clock/1", "E-Core #1", "clock", 3000), r("/intelcpu/0/clock/2", "P-Core #1", "clock", 5000)];
    expect(coresOf(turned).map((c) => [c.label, c.load?.value])).toEqual([["P-core 1", 70], ["E-core 1", 9]]);
  });

  it("falls back to the sensors, then the count, when the layout isn't known", () => {
    expect(names(coresNow(undefined, hybrid())).slice(7, 9)).toEqual(["P-core 8", "E-core 1"]);
    expect(names(coresNow(r5600x, []))).toEqual(["Core 1", "Core 2", "Core 3", "Core 4", "Core 5", "Core 6"]);
    expect(coresNow(undefined, [])).toEqual([]);
  });

  it("counts the busy ones, one at least, and none where nothing says", () => {
    const loads = (...at: number[]) => coresNow(i79700, at.map((v, i) => r(`/intelcpu/0/load/${i + 2}`, `CPU Core #${i + 1}`, "load", v)));
    expect([coresBusy(loads(90, 60, 25, 24, 3, 1, 1, 0)), coresBusy(loads(2, 1, 0, 0, 3, 1, 1, 0)), coresBusy(coresNow(i79700, []))]).toEqual([3, 1, undefined]);
  });
});

describe("the boost by cores in use", () => {
  const steps = (text: string | undefined, bus = 100) => turboSteps(text, bus).map((s) => `${s.cores}: ${s.times}x ${s.mhz}`);
  it("gives each number of cores its own step", () => {
    expect(steps("47x with 1 core, 46x with 2, 45x with 3 to 4, 43x with 5 to 8")).toEqual(["1: 47x 4700", "2: 46x 4600", "3: 45x 4500", "4: 45x 4500", "5: 43x 4300", "6: 43x 4300", "7: 43x 4300", "8: 43x 4300"]);
    expect(steps("47x with 1 core", 102)).toEqual(["1: 47x 4794"]);
  });
  it("gives none from words it can't read whole", () => {
    expect([steps(undefined), steps("It varies"), steps("45x with 3 to 4")]).toEqual([[], [], []]);
  });
});
