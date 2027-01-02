// Advice that was wrong once: unsafe on some PC, at odds with another piece, or carried over from parts that are gone.
import { describe, expect, it } from "vitest";
import {
  adviceFor, cleanRuns, fanUse, fitAt, inBios, isChange, readBack, startOf, startRun, stillOn, supplyNeed, factsOf, tuningOf, undone, wentWrong,
  type AdviceChange, type AdviceInput, type CurveTool, type PCEvent, type PowerTool, type Reading, type UnitFacts,
} from "../src";
import { NOW, week } from "./fixtures/adviceLog";
import { board, cpu, input, kit, owner, withFacts, without, x3dExpoOff, type Row } from "./fixtures/advicePcs";
import { duty, ownerPlay, ownerUnits, ownerWeek } from "./fixtures/ownerWeek";
import { rx6700xt } from "./fixtures/units/gpu";
import { units as z370 } from "./fixtures/z370";

const blueScreen = (ago: number): PCEvent => ({ t: NOW - ago, log: "System", source: "BugCheck", id: 1001, level: "error", kind: "crash", message: "The computer has rebooted from a bugcheck. The bugcheck was: 0x0000001a (0x0, 0x0)." });
const by = (i: AdviceInput, id: string) => adviceFor(i).find((a) => a.id === id);
const change = (i: AdviceInput, id: string) => { const a = by(i, id); if (!a || !isChange(a)) throw new Error(`no ${id}: ${a?.state}`); return a; };
const facts = (units: UnitFacts[], id: string, f: UnitFacts["facts"]) => units.map((u) => (u.id === id ? withFacts(u, f) : u));
const cool = (days: number) => Array.from({ length: days * 144 }, (_, k) => ({ t: NOW - k * 600_000, cpu: 60, gpu: 60 })) as unknown as AdviceInput["history"];
const D4: Row = ["XMP 1", "DDR4-3000", "15-17-17-35", 52, 525, 1.35];

describe("memory", () => {
  it("gives no timings a broken stick's list would send under the chips' own limits", () => {
    const i = { ...input([...without(owner, "ram"), ...kit({ row: ["XMP 1", "DDR4-3200", "9-1-1-2", 3, 1, 1.35] })]), ramTimings: "9-1-1-2" };
    expect(by(i, "mem.tighter")).toBeUndefined();
    expect(by(i, "mem.faster")).toBeUndefined();
  });
  it("cools hot sticks before it tunes them", () => {
    const i = { ...input([...without(owner, "ram"), ...kit({ row: D4 })]), ramTimings: D4[2] };
    expect(by(i, "mem.tighter")).toBeDefined();
    i.pc.readings = [{ id: "d", part: "ram", name: "DIMM #1", type: "temperature", value: 88 } as Reading];
    expect(adviceFor(i).filter((a) => a.part === "ram" && isChange(a)).map((a) => a.id)).toEqual(["mem.heat"]);
  });
  it("never says to lower only the voltage of sticks overclocked by hand", () => {
    const at = (volts: number, alike: boolean) => input([...without(owner, "ram"), ...kit({ row: ["XMP 1", "DDR4-2666", "16-18-18-38", 56, 467, 1.2], others: D4, on: false, alike, facts: { "ram.voltage": volts } })]);
    for (const alike of [true, false]) {
      expect(by(at(1.35, alike), "mem.volts")).toBeUndefined();
      expect(change(at(1.6, alike), "mem.volts").set).toMatchObject([{ what: "Memory speed and voltage", to: "Auto, both together" }]);
    }
  });
  it("sends sticks overclocked by hand back to Auto after memory crashes, before it blames a stick", () => {
    const i = { ...input(z370.map((u) => (u.kind === "all" ? withFacts(u, { "ram.alike": true }) : u))), events: [1, 2, 3].map((d) => blueScreen(d * 864e5)) };
    const a = change(i, "mem.unstable");
    expect(a.set).toMatchObject([{ what: "Memory speed, timings and voltage", now: "2933 MT/s, rated 2400", to: "Auto, all three" }]);
    expect(a.steps[0]).toBe("Set all three back to Auto in BIOS setup.");
  });
  it("offers no profile on a board that can't run one when nothing says what the processor takes", () => {
    const h610 = [cpu("Intel Core i5-12999Z"), board("ASRock", "H610M", "Intel H610"), ...kit({ row: ["XMP 1", "DDR5-6000", "30-38-38-96", 134, 885, 1.35], on: false })].map((u) => (u.part === "cpu" ? { ...u, facts: Object.fromEntries(Object.entries(u.facts).filter(([k]) => k !== "cpu.memory")) } : u));
    expect(by(input(h610), "mem.profile")).toBeUndefined();
  });
});

describe("the processor", () => {
  const k = (more: Partial<AdviceInput> = {}, facts: Record<string, string | number> = {}) => input([cpu("Intel Core i7-9700K", { unlocked: "Multiplier unlocked", turboRatios: "49x with 1 core, 46x with 5 to 8", tjmax: 100, tdp: 95, pl1: 95, ...facts }), board("ASRock", "Board", "Intel Z390"), ...kit({ row: D4 }), ...ownerUnits.filter((u) => u.part === "gpu" || u.part === "psu")], more);
  it("raises a clock only with a week that shows room in heat", () => {
    expect(by(k(), "cpu.clock")).toBeUndefined();
    expect(by(k({ history: cool(7) }), "cpu.clock")).toMatchObject({ state: "try" });
  });
  it("asks no more of a supply that's too small already", () => {
    expect(by(k({ history: cool(7), psuWatts: 850 }), "cpu.clock")).toBeDefined();
    expect(by(k({ history: cool(7), psuWatts: 300 }), "psu.room")).toMatchObject({ state: "careful" });
    expect(by(k({ history: cool(7), psuWatts: 300 }), "cpu.clock")).toBeUndefined();
  });
  it("sends clocks and voltages to the BIOS whoever made the board, with the way back from a black screen", () => {
    for (const a of [change(k({ history: cool(7) }), "cpu.clock"), change(input([...without(x3dExpoOff, "motherboard"), board("NZXT", "N7", "AMD B650")]), "cpu.curve")]) {
      expect(inBios(a), a.id).toBe(true);
      expect(a.undo.join(" "), a.id).toMatch(/Clear the CMOS/);
    }
  });
});

describe("fans", () => {
  const sample = (duty: number, rpm: number, load: number) => ({ temp: load ? 65 : 38, duty, rpm, load });
  it("keeps over the duty a fan stood still at, though it was seen turning under it", () => {
    const many = (n: number, s: ReturnType<typeof sample>) => Array.from({ length: n }, () => s);
    const use = fanUse([...many(60, sample(25, 0, 0)), ...many(5, sample(20, 300, 0)), ...many(80, sample(50, 900, 90))]);
    expect(use).toMatchObject({ floor: 50 });
    // The moment it starts isn't standing still.
    expect(fanUse([...many(60, sample(25, 400, 0)), sample(40, 0, 90), ...many(80, sample(50, 900, 90))])).toMatchObject({ floor: 25 });
  });
  it("makes no curve for a fan that ignores its setting, only puts its header right", () => {
    const fans = [{ name: "Fan #1", duty: ({ cpu: c }: { cpu: number }) => duty([40, 50], [80, 100])(c), rpm: () => 1200 }];
    const list = adviceFor(ownerWeek(week({ ...ownerPlay, gpu: { rest: [36, 41], game: [55, 60], peak: 62 }, fans }))).filter((a) => a.part === "fans" && isChange(a)).map((a) => a.id);
    expect(list).toEqual(["fan.mode"]);
  });
  it("doesn't ask case fans to run quieter and to cool the card more at once", () => {
    const loud = ownerPlay.fans!.map((f) => ({ ...f, duty: ({ cpu: c }: { cpu: number }) => duty([40, 40], [80, 90])(c) }));
    for (const peak of [66, 82]) {
      const ids = adviceFor(ownerWeek(week({ ...ownerPlay, gpu: { rest: [36, 41], game: [58, 64], peak }, fans: loud }))).filter(isChange).map((a) => a.id);
      expect(ids.filter((x) => x === "fan.curve" || x === "fan.follow"), String(peak)).toEqual([peak === 66 ? "fan.curve" : "fan.follow"]);
    }
  });
});

describe("the card, its supply and the screen", () => {
  it("lowers an AMD card 20% at most, and sends its fans to AMD's own app", () => {
    const units = [...without(ownerUnits, "gpu"), withFacts(rx6700xt, { "gpu.limit.powerRange": "-50% to +15%, now 0%", "gpu.limit.temp": 90 })];
    expect(change(input(units), "gpu.power").set[0].to).toBe("-20%");
    const hot = { ...ownerPlay, card: rx6700xt.name, gpu: { rest: [36, 41] as [number, number], game: [75, 84] as [number, number], peak: 89 } };
    expect(change({ ...input(units), now: NOW, ...week(hot) }, "gpu.fan").set[0].where).toMatch(/^AMD Software/);
  });
  it("counts both cards of a PC with two", () => {
    const card = ownerUnits.find((u) => u.name.includes("3070"))!, one = supplyNeed(factsOf(input(ownerUnits)))!, two = supplyNeed(factsOf(input([...ownerUnits, { ...card, id: "second", main: false }])))!;
    expect(two.card).toBe(one.card! * 2);
    expect(two.asked).toBeUndefined();
    expect(by({ ...input([...ownerUnits, { ...card, id: "second", main: false }]), psuWatts: 550 }, "psu.room")).toMatchObject({ state: "careful" });
  });
  const screen = ownerUnits.find((u) => u.part === "display")!, seen = (f: UnitFacts["facts"]) => input(facts(ownerUnits, screen.id, f));
  it("caps frames inside the range the screen follows, and only once it runs at its fastest", () => {
    expect(change(seen({ "display.adaptive": "Yes, 48 to 120 Hz", "display.refresh": 165, "display.refreshMax": 165 }), "gpu.cap").set[1].to).toBe("117 fps");
    const slow = seen({ "display.refresh": 120, "display.refreshMax": 165 });
    expect(by(slow, "screen.refresh")).toMatchObject({ state: "try" });
    expect(by(slow, "gpu.cap")).toBeUndefined();
  });
  it("offers 10-bit only when it also fits at the fastest rate", () => {
    const at = (mhz: string) => by(seen({ "display.bits": "8-bit", "display.panelBits": "10-bit", "display.hdr": "On", "display.format": "RGB", "display.timings": { cols: ["Resolution", "Rate", "Pixel clock"], rows: [["2560 × 1440", "240 Hz", mhz]] } }), "screen.bits");
    expect(at("800 MHz")).toBeDefined();
    expect(at("1000 MHz")).toBeUndefined();
  });
});

describe("what's kept from another day", () => {
  const tighter = change(ownerWeek(), "mem.tighter"), power = change(ownerWeek(), "gpu.power"), curve = change(ownerWeek(), "gpu.fan");
  it("brings a stored value inside what the tool allows now", () => {
    const t = power.tool as PowerTool, c = curve.tool as CurveTool;
    expect(fitAt(t, { kind: "power", to: 900 })).toEqual({ kind: "power", to: t.max });
    expect(fitAt(t, { kind: "power", to: -5 })).toEqual({ kind: "power", to: t.min });
    expect(fitAt(t, { kind: "volts", to: 900 })).toBeUndefined();
    expect(fitAt(t, { kind: "power", to: null } as never)).toBeUndefined();
    const old = fitAt(c, { kind: "curve", points: [{ temp: 40, duty: 0 }, { temp: 60, duty: 5 }, { temp: 99, duty: 40 }] });
    expect(old).toEqual({ kind: "curve", points: [{ temp: 40, duty: c.limits.floor }, { temp: 60, duty: c.limits.floor }, { temp: c.limits.full, duty: 100 }] });
    expect(fitAt(c, startOf(c))).toEqual(startOf(c));
  });
  it("lets go of a run once its memory, board or card is another", () => {
    const run = (a: AdviceChange) => cleanRuns(JSON.parse(JSON.stringify([startRun(a, a.tool && startOf(a.tool), NOW, ownerUnits)])))[0];
    expect(stillOn(run(tighter), ownerUnits)).toBe(true);
    expect(stillOn(run(tighter), undefined)).toBe(true);
    expect(stillOn(run(tighter), [...without(ownerUnits, "ram"), ...kit({ row: D4 })])).toBe(false);
    expect(stillOn(run(tighter), [...without(ownerUnits, "motherboard"), board("ASRock", "Z390", "Intel Z390")])).toBe(false);
    expect(stillOn(run(power), ownerUnits.map((u) => (u.id === power.unit ? { ...u, name: "NVIDIA GeForce RTX 5080" } : u)))).toBe(false);
    expect(stillOn(run(power), [...without(ownerUnits, "gpu"), rx6700xt])).toBe(false);
  });
  it("takes back Kept when Rig reads the old value again", () => {
    const off = input([...without(owner, "ram"), ...kit({ row: D4, on: false })]), list = tuningOf(off).advice, xmp = { ...startRun(change(off, "mem.profile"), undefined, NOW), kept: NOW };
    expect(undone(xmp, list)).toBe(true);
    expect(undone(wentWrong(xmp, NOW), list)).toBe(false);
    // Timings typed over a profile go with it. Without that, Rig can't see them, so they stay.
    expect(undone({ ...startRun(tighter, undefined, NOW), kept: NOW }, list)).toBe(true);
    expect(undone({ ...startRun(tighter, undefined, NOW), kept: NOW }, adviceFor(ownerWeek()))).toBe(false);
  });
  it("says when the board threw the timings out and started at its plain speed", () => {
    const r = { ...startRun(tighter, startOf(tighter.tool!), NOW), step: "test" as const }, fell = ownerUnits.map((u) => (u.part === "ram" && u.kind !== "stick" ? withFacts(u, { "ram.speed": 2133 }) : u));
    expect(readBack(r, { units: ownerUnits }, NOW + 1)).toEqual({ say: "It started. Test it now." });
    expect(readBack(r, { units: fell }, NOW + 1)).toEqual({ took: false, say: "Memory fell back to 2133. It didn't take." });
  });
  it("leaves out a stored place that isn't one", () => {
    const [r] = cleanRuns([{ ...startRun(power, { kind: "power", to: 175 }, NOW), at: { kind: "curve", points: null } }]);
    expect(r.at).toBeUndefined();
    expect(r.typed.length).toBe(2);
  });
});
