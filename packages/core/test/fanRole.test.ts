// What the screens say about a PC's fans from its readings alone. The sample PC reads its board's fans by number only, as
// many boards do: a fan on input 1 at a steady 2,284 rpm while set to 13%, one on input 2 that stops at rest, and four inputs
// with nothing plugged in.
import { describe, expect, it } from "vitest";
import { buildPC, categoryState, fansNow, hardwareFacts, slowOrLoud, type Inventory, type Sensor, type Snapshot } from "../src";
import { fixtures } from "../src/demo";

const NOW = Date.UTC(2026, 11, 13, 12, 0);
const atlas = (): Inventory => structuredClone(fixtures.atlas.inv);
const lpc = "/lpc/nct6795d/0";
const fan = (n: number, rpm: number, max: number): Sensor => ({ id: `${lpc}/fan/${n - 1}`, hw: "board", hwName: "Nuvoton NCT6795D", type: "fan", name: `Fan #${n}`, value: rpm, min: 0, max });
const duty = (n: number, pct: number): Sensor => ({ id: `${lpc}/control/${n - 1}`, hw: "board", hwName: "Nuvoton NCT6795D", type: "control", name: `Fan #${n}`, value: pct, min: null, max: null });
const base: Sensor[] = [
  { id: "/intelcpu/0/temperature/0", hw: "cpu", hwName: "CPU", type: "temperature", name: "CPU Package", value: 42, min: null, max: null },
  { id: "/intelcpu/0/load/0", hw: "cpu", hwName: "CPU", type: "load", name: "CPU Total", value: 14, min: null, max: null },
];
const sample = (more: Sensor[] = []): Snapshot => ({
  at: NOW, elevated: true,
  sensors: [...base, fan(1, 2284, 2308), fan(2, 0, 671), fan(3, 0, 0), fan(4, 0, 0), duty(1, 13), duty(2, 0), duty(3, 58), duty(4, 58), ...more],
});
const pcOf = (snap: Snapshot) => { const { findings: _f, ...pc } = buildPC(atlas(), snap, null); return pc; };

describe("a PC's fans", () => {
  it("gives the processor no fan when no input's name says which is its fan", () => {
    const pc = pcOf(sample());
    expect(pc.parts!.cpu.fan).toBeUndefined();
    const named = pcOf({ ...sample(), sensors: sample().sensors.map((s) => (s.id === `${lpc}/fan/0` ? { ...s, name: "CPU Fan" } : s)) });
    expect(named.parts!.cpu.fan).toBe(2284);
  });

  it("gives each fan the fastest it has turned, not a made-up top speed", () => {
    // Fan 2 has gone no faster than 671 rpm, so nothing on screen or in the chat calls 2,000 rpm its top speed.
    expect(pcOf(sample()).fans!.map((f) => [f.label, f.max])).toEqual([["Fan 1", 2308], ["Fan 2", 671]]);
  });

  it("calls the Cooling part Fans, not case fans, since Rig can't tell which is which", () => {
    expect(pcOf(sample()).parts!.fans.name).toBe("Fans");
  });

  it("keeps a fan that stops at rest and leaves out inputs that never turned", () => {
    const pc = pcOf(sample());
    expect(pc.fans!.map((f) => [f.label, f.rpm])).toEqual([["Fan 1", 2284], ["Fan 2", 0]]);
    expect(pc.parts!.fans.specs).toEqual([["Fan 1", "2,284 rpm"], ["Fan 2", "0 rpm"]]);
    expect(fansNow(pc.readings!).map((f) => f.label)).toEqual(["Fan 1", "Fan 2"]);
  });

  it("gives each fan the duty its control is set to", () => {
    const pc = pcOf(sample());
    expect(pc.fans!.map((f) => f.duty)).toEqual([13, 0]);
    expect(fansNow(pc.readings!).map((f) => f.duty)).toEqual([13, 0]);
  });

  it("counts the board's fans for Upgrades from the same readings", () => {
    const pc = pcOf(sample());
    const facts = hardwareFacts(atlas());
    expect(categoryState("fans", facts, undefined, pc.fans!.filter((f) => !f.card).length).have).toBe("2 fans on the board");
    expect(categoryState("fans", facts).have).toBe("Windows can't see them");
  });
});

describe("a fan that's fast while nothing is busy", () => {
  it("says a fan that ignores its 13% setting may be a pump or a fixed-speed header, and doesn't blame dust", () => {
    const a = slowOrLoud({ pc: pcOf(sample()), processes: [], now: NOW });
    const c = a.causes[0];
    expect(c.id).toBe("fan-fixed-speed");
    expect(c.title).toBe("Fan 1 runs fast at one speed");
    expect(c.evidence).toBe("Fan 1 at 2,284 rpm while set to 13%, processor 14% busy");
    expect(c.why).toMatch(/pump/);
    expect(a.causes.map((x) => `${x.title} ${x.why}`).join(" ")).not.toMatch(/dust|fan settings/i);
  });

  it("says the same of a fan that held one speed while the processor's heat moved over the last hour", () => {
    const snap = sample();
    snap.sensors = snap.sensors.filter((s) => s.type !== "control");
    const history = [40, 41, 42, 47, 48, 49, 55, 56, 57].map((cpu, i) => ({ t: NOW - (9 - i) * 5 * 60_000, cpu, gpu: 35, busy: false, cpuLoad: 15, fan: 2280 + (i % 2) * 20, boardFan: 2280 + (i % 2) * 20 }));
    const c = slowOrLoud({ pc: pcOf(snap), processes: [], history, now: NOW }).causes[0];
    expect(c.id).toBe("fan-fixed-speed");
    expect(c.evidence).toMatch(/^Near 2,\d{3} rpm with the processor anywhere from 4\d°C to 5\d°C in the last hour$/);
  });

  it("without a duty or a history, names the settings or a pump, not dust, when nothing is hot", () => {
    const snap = sample();
    snap.sensors = snap.sensors.filter((s) => s.type !== "control");
    const c = slowOrLoud({ pc: pcOf(snap), processes: [], now: NOW }).causes[0];
    expect(c.id).toBe("fans-fast");
    expect(c.why).not.toMatch(/dust/i);
  });
});
