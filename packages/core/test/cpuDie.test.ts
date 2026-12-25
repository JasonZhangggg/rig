import { describe, expect, it } from "vitest";
import { coresIn, coresOf, dieOf, type DieGroup, type Reading } from "../src";
import { cpuUnits } from "../src/demo/units/cpu";
import { i713700k, i79700, r5600x, r7950x3d } from "./fixtures/units/cpu";

const r = (id: string, name: string, type: Reading["type"], value: number): Reading => ({ id, part: "cpu", name, type, value });
const seen = (g: DieGroup) => ({ cores: g.cores.map((c) => c.short).join(" "), clusters: g.clusters.map((c) => c.cores.map((x) => x.short).join(" ")), l3Mb: (g.l3Kb ?? 0) / 1024 });
const demo = (pc: "atlas" | "pebble" | "comet" | "forge") => dieOf(cpuUnits(pc)[0], [])!;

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

describe("the processor drawn as its cores sit", () => {
  it("draws an i7-9700 as eight plain cores, no threads doubled, over one L3", () => {
    const d = dieOf(i79700, [])!;
    expect(d.groups.map(seen)).toEqual([{ cores: "1 2 3 4 5 6 7 8", clusters: [], l3Mb: 12 }]);
    expect(d.groups[0].cores.every((c) => c.threads === 1 && c.l2Kb === 256)).toBe(true);
    expect(d.says).toBe("8 cores, 8 threads");
    expect(d.apart).toBeUndefined();
  });

  it("puts E-cores in the fours that share an L2, beside P-cores with their own", () => {
    const d = dieOf(i713700k, [])!;
    expect(d.groups.map(seen)).toEqual([{ cores: "P1 P2 P3 P4 P5 P6 P7 P8", clusters: ["E1 E2 E3 E4", "E5 E6 E7 E8"], l3Mb: 30 }]);
    expect(d.groups[0].clusters[0].l2Kb).toBe(4096);
    expect(d.says).toBe("8 P-cores, 8 E-cores, 24 threads");
  });

  it("keeps a Core Ultra's LP E-cores apart, since they have no part in the L3", () => {
    const d = demo("pebble");
    expect(d.groups.map(seen)).toEqual([{ cores: "P1 P2 P3 P4 P5 P6", clusters: ["E1 E2 E3 E4", "E5 E6 E7 E8"], l3Mb: 24 }]);
    expect(seen(d.apart!)).toEqual({ cores: "", clusters: ["LP1 LP2"], l3Mb: 0 });
    expect(d.says).toBe("6 P-cores, 8 E-cores, 2 LP E-cores, 22 threads");
  });

  it("draws a 7950X3D as two groups, only the first with V-Cache, with each one's heat", () => {
    const heat = [r("a", "Core (Tctl/Tdie)", "temperature", 60), r("b", "CCD1 (Tdie)", "temperature", 55.4), r("c", "CCD2 (Tdie)", "temperature", 48)];
    const d = dieOf(r7950x3d, heat)!;
    expect(d.groups.map((g) => [g.name, g.cores.length, g.l3Kb! / 1024, (g.vCacheKb ?? 0) / 1024, g.temp])).toEqual([["CCD 1", 8, 96, 64, 55], ["CCD 2", 8, 32, 0, 48]]);
    // Nothing says these are chiplets when the heat sensors don't match them.
    expect(dieOf(r7950x3d, [])!.groups.map((g) => g.name)).toEqual(["Group 1", "Group 2"]);
  });

  it("names the V-Cache on a processor with one group, and none on one without", () => {
    expect([demo("atlas"), demo("comet"), demo("forge")].map((d) => [d.groups.length, d.groups[0].l3Kb! / 1024, (d.groups[0].vCacheKb ?? 0) / 1024])).toEqual([[1, 96, 64], [1, 16, 0], [1, 12, 0]]);
  });

  it("puts each sensor on its own core by the thread it counts, on a mixed processor", () => {
    const d = dieOf(i713700k, hybrid())!, g = d.groups[0];
    expect(g.cores[2]).toMatchObject({ short: "P3", load: 60, mhz: 5002, temp: 42 });
    expect(g.clusters[1].cores[3]).toMatchObject({ short: "E8", load: 23, mhz: 3915, temp: 55 });
    expect(d.busiest?.short).toBe("P3");
    expect(d.live).toBe(true);
  });

  it("counts a mixed processor's cores once, though its loads and clocks are named apart", () => {
    const cores = coresOf(hybrid());
    expect(cores).toHaveLength(16);
    expect(cores[8]).toMatchObject({ label: "E-core 1", load: { value: 16 }, clock: { value: 3908 } });
    expect(coresIn(dieOf(undefined, hybrid())).map((c) => c.short).join(" ")).toBe("P1 P2 P3 P4 P5 P6 P7 P8 E1 E2 E3 E4 E5 E6 E7 E8");
    // Where Windows counts an E-core first, the clocks' own numbers say so.
    const turned = [r("/intelcpu/0/load/2", "CPU Core #1", "load", 9), r("/intelcpu/0/load/3", "CPU Core #2", "load", 70), r("/intelcpu/0/clock/1", "E-Core #1", "clock", 3000), r("/intelcpu/0/clock/2", "P-Core #1", "clock", 5000)];
    expect(coresOf(turned).map((c) => [c.label, c.load?.value])).toEqual([["P-core 1", 70], ["E-core 1", 9]]);
  });

  it("falls back to a plain set of cores when the layout isn't known", () => {
    // An older helper gives no layout: the sensors still name each core, or the count says how many.
    expect(dieOf(undefined, hybrid())!.groups.map((g) => [g.cores.length, g.clusters.length, g.l3Kb])).toEqual([[16, 0, undefined]]);
    expect(dieOf(r5600x, [])!.groups[0].cores.map((c) => c.label)).toEqual(["Core 1", "Core 2", "Core 3", "Core 4", "Core 5", "Core 6"]);
    expect(dieOf(undefined, [])).toBeNull();
  });
});
