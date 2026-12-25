// The tuning advice as a person reads it, on whole PCs, and what must hold for every PC there is.
import { describe, expect, it } from "vitest";
import {
  CHIPSETS, RULE_BOOKS, adviceFor, inWords, isChange, memoryTries, tuningShut, type Advice, type AdviceInput, type LoadSample, type LoadTestResult, type PCEvent, type Reading, type UnitFacts,
} from "../src";
import { demoUnits } from "../src/demo/units";
import { adviceLine, adviceProblems } from "./adviceCheck";
import { NOW, board, changed, cpu, expo, input, kit, oldRaptor, owner, without, x3dExpoOff, type Row } from "./fixtures/advicePcs";

const DAY = 864e5;
/** The lines this file is about. The graphics card's, the fans' and the rest are in adviceParts.test.ts. */
const HERE = new Set(["ram", "cpu", "motherboard", "windows"]);
const lines = (i: AdviceInput) => adviceFor(i).filter((a) => HERE.has(a.part)).map(adviceLine);
const by = (i: AdviceInput, id: string): Advice | undefined => adviceFor(i).find((a) => a.id === id);
const change = (i: AdviceInput, id: string) => { const a = by(i, id); if (!a || !isChange(a)) throw new Error(`${id} isn't a change: ${a?.state}`); return a; };
const blueScreen = (ago: number): PCEvent => ({ t: NOW - ago, log: "System", source: "BugCheck", id: 1001, level: "error", kind: "crash", message: "The computer has rebooted from a bugcheck. The bugcheck was: 0x0000001a (0x0, 0x0)." });
const loadTest = (clock: number, watts: number, temp: number): LoadTestResult => ({
  kind: "load", id: "t", at: NOW - DAY, target: "cpu", minutes: 5, ranFor: 300, parts: [], events: [],
  samples: Array.from({ length: 150 }, (_, i): LoadSample => ({ s: i * 2, cpuClock: i < 20 ? 4300 : clock, cpuPower: i < 20 ? 120 : watts, cpuTemp: temp })),
});
/** The same PC with the timings in use typed in, as CPU-Z shows them: the profile's own. */
const typed = (i: AdviceInput): AdviceInput => ({ ...i, ramTimings: String((i.pc.units!.find((u) => u.kind === "stick")!.facts["ram.profiles"] as { rows: unknown[][] }).rows[0][2]) });
const ryzen = (name: string, chipset: string, sticks: UnitFacts[]) => [cpu(name), board("ASUSTeK COMPUTER INC.", chipset, `AMD ${chipset}`), ...sticks];
const DDR4: Row = ["XMP 1", "DDR4-3600", "18-22-22-42", 64, 630, 1.35];

describe("the owner's PC", () => {
  it("shows a short list, the worthwhile first", () => {
    expect(lines(input(owner))).toEqual([
      "try Turn on Resizable BAR: Re-Size BAR Off -> On | If your board has it | low",
      "waiting Room for more power: Run Rig's processor test for 5 minutes",
      "waiting Tighter timings: Type the timings in use",
      "blocked Can't raise its clock: The i7-9700 is locked",
      "right XMP is on: 3000 MT/s, as sold",
      "right Both channels in use: One stick on each",
      "right Leave voltage alone: 1.35 V, as XMP asks",
      "right Past the promised speed: 3000 MT/s, Intel promises 2666",
      "right Keep memory integrity on: On",
      "right BIOS update: no rush: 2.D0, Aug 9, 2024",
      "right Leave tREFI on Auto: Standard is 7.8 µs",
    ]);
  });
  it("gives timings to try only once the timings in use are typed in, and match the profile", () => {
    expect(lines(typed(input(owner))).slice(0, 2)).toEqual([
      "try Tighter timings: Timings 15-17-17-35 -> 15-16-16-35, If that passes 14-16-16-35, Voltage 1.35 V, no change | First data 32.7 -> 31.3 ns | files",
      "try One speed up: Speed 3000 -> 3200 MT/s, Timings 15-17-17-35 -> 16-19-19-38, Voltage 1.35 V, no change | +7% bandwidth, same wait | files",
    ]);
    for (const i of [input(owner), { ...input(owner), ramTimings: "16-20-20-40" }, { ...input(owner), ramTimings: "15" }]) {
      expect(memoryTries(i)).toEqual([]);
      expect(adviceFor(i).filter((a) => a.part === "ram" && isChange(a)).map((a) => a.id)).toEqual([]);
    }
  });
  it("says where to set it, how to test it and how to get back, with this board's own jumper", () => {
    const a = change(typed(input(owner)), "mem.tighter");
    expect(a.set[0]).toEqual({ what: "Timings", now: "15-17-17-35", to: "15-16-16-35", where: "OC > Advanced DRAM Configuration" });
    expect(a.steps[0]).toBe("Back up your files.");
    expect(a.steps[1]).toContain("tRC to 51");
    expect(a.test.join(" ")).toMatch(/memory test.*MemTest86.*One error is a fail/);
    expect(a.undo.join(" ")).toMatch(/Load XMP again.*JBAT1 for 5 to 10 seconds/);
  });
  it("gives the memory page the same figures", () => {
    expect(memoryTries(typed(input(owner))).map((t) => [t.name, t.timings.mts, inWords(t.timings), t.timings.rc, t.timings.rfc])).toEqual([
      ["Tighter", 3000, "15-16-16-35", 51, 525], ["Tighter still", 3000, "14-16-16-35", 51, 525], ["Faster", 3200, "16-19-19-38", 57, 560],
    ]);
  });
  it("warns that its board may lack Resizable BAR, since NVIDIA's list starts at the 10th Gen", () => {
    expect(change(input(owner), "bios.rebar").why).toMatch(/10th Gen/);
  });
  it("offers more power only once Rig's own test shows the limit holding it back with room in heat", () => {
    const held = change(input(owner, { tests: [loadTest(3700, 65, 62)] }), "cpu.power");
    expect(adviceLine(held)).toBe("try Raise the power limit: Long power limit 65 W -> 75 W, then 10 W more | +16% at most, long work | heat");
    expect(held.why).toBe("It drops to 3.7 of 4.3 GHz to stay in 65 W.");
    expect(by(input(owner, { tests: [loadTest(4300, 58, 62)] }), "cpu.power")).toMatchObject({ state: "right", is: "65 W, not holding it back" });
    expect(by(input(owner, { tests: [loadTest(3700, 65, 91)] }), "cpu.power")).toMatchObject({ state: "blocked", by: "Heat: 91°C at 65 W" });
  });
  it("warns about the SATA mode before a CMOS clear when Optane runs as a cache", () => {
    const i = typed(input(owner));
    i.pc.optane = { mode: "raid" } as AdviceInput["pc"]["optane"];
    expect(change(i, "mem.faster").undo.join(" ")).toMatch(/SATA mode/);
  });
});

describe("other PCs", () => {
  it("turns EXPO on for a 7800X3D and undervolts it, without a word of a faster clock", () => {
    expect(lines(input(x3dExpoOff)).slice(0, 2)).toEqual([
      "try Turn on EXPO: Memory speed 4800 MT/s -> EXPO 1, 6000 MT/s | +25% bandwidth | files",
      "try Undervolt with Curve Optimizer: Curve Optimizer All cores, negative 10 | Cooler, slightly faster | crash",
    ]);
    expect(memoryTries(input(x3dExpoOff))).toEqual([]);
    expect(by(input(x3dExpoOff), "cpu.clock")).toBeUndefined();
  });
  it("wants AMD's voltage cap in before EXPO on a BIOS from 2022", () => {
    const i = input(changed(x3dExpoOff, "motherboard", { "motherboard.biosDate": "2022-11-18" }));
    expect(lines(i)[0]).toBe("careful Update BIOS before EXPO: BIOS Nov 18, 2022 -> May 2023 or newer | SoC capped at 1.3 V | low");
    expect(change(i, "mem.profile").steps[0]).toBe("Update the BIOS first.");
  });
  it("picks EXPO over XMP on AMD, and stops at 6000 on AM5", () => {
    const on = [...without(x3dExpoOff, "ram"), ...kit({ row: expo })];
    expect(memoryTries(typed(input(on))).map((t) => t.id)).toEqual(["tighter", "tightest"]);
    expect(memoryTries(typed(input(on)))[1].timings.cl).toBe(28);
  });
  it("sees the memory controller at half speed, and calls it right at the memory's own", () => {
    const at = (mhz: number) => { const i = input([...without(x3dExpoOff, "ram"), ...kit({ row: expo })]); i.pc.readings = [{ id: "u", part: "cpu", name: "Uncore", type: "clock", value: mhz } as Reading]; return i; };
    expect(adviceLine(by(at(1500), "mem.sync")!)).toBe("try Run controller 1:1: UCLK Half the memory clock -> UCLK=MEMCLK | Quicker answers from memory | files");
    expect(by(at(3000), "mem.sync")).toMatchObject({ state: "right", is: "1:1 at 3000 MHz" });
  });
  it("puts the BIOS first on a 14900K without Intel's fix, and tunes nothing until it's in", () => {
    const a = adviceFor(input(oldRaptor));
    expect(adviceLine(a[0])).toBe("careful Update the BIOS first: Microcode 0x123 -> 0x12F or later | Stops wear from high voltage | low");
    expect(a.filter((x) => x.state === "try")).toEqual([]);
    expect(memoryTries(input(oldRaptor))).toEqual([]);
    expect(tuningShut(input(oldRaptor))).toBe("worn");
    const fixed = input(changed(oldRaptor, "cpu", { "cpu.microcode": "0x12F", "cpu.pl1": 4095 }));
    expect(lines(fixed)[0]).toBe("try Use Intel's own limits: BIOS preset No limit -> Intel Default Settings | Cooler, less wear | none");
  });
  it("tunes no timings on four mixed sticks, and loads the slower kit's profile", () => {
    const i = input(ryzen("AMD Ryzen 5 5600X", "B550", kit({ row: DDR4, sticks: 4, on: false, alike: false, others: ["XMP 1", "DDR4-3200", "16-18-18-38", 56, 560, 1.35] })));
    expect(by(i, "mem.mixed")).toMatchObject({ state: "blocked", by: "The sticks aren't one kit" });
    expect(change(i, "mem.profile").set[0].to).toBe("XMP 1, 3200 MT/s");
    expect(change(i, "mem.profile").steps.at(-1)).toBe("Won't start with 4 sticks? Try 2933, then 2666.");
    expect(memoryTries(i)).toEqual([]);
  });
  it("tells a four stick kit what AMD promises for four", () => {
    const i = typed(input([...without(x3dExpoOff, "ram"), ...kit({ row: expo, sticks: 4 })]));
    expect(by(i, "mem.spec")).toMatchObject({ is: "6000 MT/s, AMD promises 3600 with four sticks" });
    expect(memoryTries(i).map((t) => t.id)).not.toContain("faster");
  });
  it("tunes memory but not the clock on a B760 board, and neither on a B460", () => {
    const i5 = (gen: string, chip: string, on: boolean) => input([cpu(`Intel Core i5-${gen}`, { unlocked: "Multiplier unlocked" }), board("ASRock", chip, `Intel ${chip}`), ...kit({ row: ["XMP 1", "DDR4-3200", "16-18-18-38", 56, 560, 1.35], on })]);
    const b760 = typed(i5("13600K", "B760", true));
    expect(by(b760, "cpu.clock")).toMatchObject({ state: "blocked", by: "B760 allows memory only" });
    expect(change(b760, "mem.tighter").set[0].where).toBe("OC Tweaker > DRAM Configuration > DRAM Timing Configuration");
    expect(change(b760, "mem.gear").set[0].where).toBe("OC Tweaker > DRAM Configuration > DRAM Gear Mode");
    const capped = changed(i5("10400F", "B460", false).pc.units!, "ram", { "ram.speed": 2666, "ram.timings": "19-19-19-43" });
    expect(by(input(capped), "mem.profile")).toMatchObject({ state: "blocked", by: "B460: 2666 MT/s at most", costs: "-17% bandwidth against the kit's 3200" });
    expect(memoryTries(input(capped))).toEqual([]);
  });
  it("rounds an odd CL the way Gear Down does on AMD's DDR4", () => {
    const i = typed(input(ryzen("AMD Ryzen 5 5600X", "B550", kit({ row: ["XMP 1", "DDR4-3600", "17-19-19-39", 58, 630, 1.35], facts: { "ram.cr": "1T, with Gear Down Mode" } }))));
    expect(change(i, "mem.tighter").why).toBe("With Gear Down on, CL17 runs as 18.");
    expect(memoryTries(i)[1].timings.cl).toBe(16);
  });
  it("keeps an undervolt from a 5800X3D and an A620 board", () => {
    expect(by(input(ryzen("AMD Ryzen 7 5800X3D", "B550", kit({ row: DDR4 }))), "cpu.curve")).toMatchObject({ state: "blocked", by: "AMD opened only its memory" });
    expect(by(input(ryzen("AMD Ryzen 7 7800X3D", "A620", kit({ row: expo }))), "cpu.curve")).toMatchObject({ state: "blocked", by: "A620 allows memory only" });
  });
  it("finds the profile by the part number when the sticks' chips can't be read", () => {
    const [all, ...sticks] = kit({ row: DDR4, on: false }), blind = sticks.map((s): UnitFacts => ({ ...s, facts: { "ram.part": "CMK16GX4M2B3000C15" } }));
    const i = input([cpu("Intel Core i7-9700"), board("MSI", "Z370", "Intel Z370"), { ...all, facts: { ...all.facts, "ram.fast": { why: "admin" } } }, ...blind]);
    expect(adviceLine(by(i, "mem.profile")!)).toBe("try Turn on XMP: Memory speed 2133 MT/s -> 3000 MT/s | +41% bandwidth | files");
  });
  it("leaves tuning until the memory is clean after memory crashes", () => {
    const i = input(owner, { events: [blueScreen(DAY), blueScreen(3 * DAY)] }), a = adviceFor(i);
    expect(adviceLine(a[0])).toBe("careful Fix memory errors first: XMP On, 2 memory crashes this month -> Off | Fewer crashes, safer files | none");
    expect(a.some((x) => ["mem.tighter", "mem.faster", "cpu.power"].includes(x.id))).toBe(false);
    expect(memoryTries(i)).toEqual([]);
    expect(tuningShut(i)).toBe("unstable");
  });
  it("offers a laptop no clocks or timings", () => {
    for (const pc of ["pebble", "comet"] as const) expect(adviceFor(input(demoUnits(pc), {}, "laptop")).filter((a) => a.id.startsWith("mem.") || a.id.startsWith("cpu."))).toEqual([]);
  });
  it("says nothing about a virtual machine, or a PC where nothing was read", () => {
    expect(adviceFor(input(changed(owner, "windows", { "windows.vm": "Yes (Hyper-V)" })))).toEqual([]);
    expect(adviceFor(input([]))).toEqual([]);
    expect(adviceFor({ pc: { kind: "tower" }, now: NOW })).toEqual([]);
  });
  it("never says to lower memory's voltage alone: a hand overclock needs more than its label, and less loses data", () => {
    for (const volts of [1.4, 1.45, 1.5]) for (const speed of [2933, 3000, 3466]) {
      const i = input(changed(owner, "ram", { "ram.voltage": volts, "ram.speed": speed }));
      expect(by(i, "mem.volts")).toBeUndefined();
      expect(JSON.stringify(adviceFor(i))).not.toContain("DRAM Voltage");
    }
    const far = change(input(changed(owner, "ram", { "ram.voltage": 1.65 })), "mem.volts");
    expect(adviceLine(far)).toBe("careful Memory voltage past its limit: Memory speed and voltage 1.65 V -> Auto, both together | Safer for the chips | low");
    expect(far.why).toMatch(/speed comes down with it/);
  });
  it("sends one stick, two on one channel, and hot sticks to what helps", () => {
    const one = input(changed([...without(owner, "ram"), ...kit({ row: DDR4, sticks: 1 })], "ram", { "ram.channels": "Single channel (1 × 64-bit)" }));
    expect(by(one, "mem.channels")).toMatchObject({ state: "blocked", by: "Only one stick" });
    const shared = input(changed([...without(owner, "ram"), ...kit({ row: DDR4 })], "ram", { "ram.channels": "Single channel (1 × 64-bit)" }));
    expect(change(shared, "mem.channels").set[0].to).toBe("One on each channel");
    const hot = input(owner);
    hot.pc.readings = [{ id: "d", part: "ram", name: "DIMM #1", type: "temperature", value: 87.4 } as Reading];
    expect(adviceFor(hot)[0]).toMatchObject({ id: "mem.heat", state: "careful" });
  });
  it("turns back on what the BIOS has off", () => {
    const i = input(changed(owner, "cpu", { "cpu.boostState": "Off in the BIOS, or this model has none" }));
    expect(adviceLine(by(i, "cpu.boost")!)).toBe("try Turn boost on: Turbo Boost Off -> On | Up to +57% clock | none");
    const smt = input(changed(x3dExpoOff, "cpu", { "cpu.smt": "Off in the BIOS" }));
    expect(adviceLine(by(smt, "cpu.smt")!)).toBe("try Turn SMT on: SMT Off -> On | Games: 1% either way | none");
  });
});

/** Every PC below: many processors, boards and kits, with their profile on and off. */
const PROCESSORS = ["Intel Core i7-9700", "Intel Core i5-10400F", "Intel Core i9-11900K", "Intel Core i5-12400F", "Intel Core i9-14900K", "Intel Core Ultra 7 265K", "AMD Ryzen 7 2700X", "AMD Ryzen 5 3600", "AMD Ryzen 5 5600X", "AMD Ryzen 7 5800X3D", "AMD Ryzen 7 7800X3D", "AMD Ryzen 7 9800X3D"];
const BOARDS = ["Micro-Star International Co., Ltd.", "ASUSTeK COMPUTER INC.", "Gigabyte Technology Co., Ltd.", "ASRock", "Biostar"];
const KITS: Row[] = [
  ...[2400, 3000, 3200, 3600, 4000].flatMap((mts) => [14, 15, 18].flatMap((cl): Row[] => [350, 550].map((ns) => ["XMP 1", `DDR4-${mts}`, `${cl}-${cl + 2}-${cl + 2}-${2 * cl + 6}`, 3 * cl + 8, Math.ceil((ns * mts) / 2000), 1.35]))),
  ...[5200, 5600, 6000, 6400, 7200].flatMap((mts) => [28, 32, 40].map((cl): Row => [mts === 6000 ? "EXPO 1" : "XMP 1", `DDR5-${mts}`, `${cl}-${cl + 6}-${cl + 6}-${2 * cl + 16}`, 3 * cl + 22, Math.ceil((295 * mts) / 2000), 1.35])),
];
const every = function* () {
  let n = 0;
  for (const row of KITS) for (const c of PROCESSORS) for (const on of [true, false]) {
    const amd = c.startsWith("AMD"), chips = Object.keys(CHIPSETS).filter((k) => /^[ABX]/.test(k) === amd || (!amd && k.startsWith("B")));
    n++;
    yield { row, pc: input([cpu(c, { unlocked: n % 3 ? "Multiplier unlocked" : "Multiplier locked", turboRatios: "47x with 1 core, 43x with 5 to 8", microcode: "0x12F", signature: "000B0671", tjmax: 100, pl1: n % 2 ? 65 : 4095 }), board(BOARDS[n % BOARDS.length], "Board", `${amd ? "AMD" : "Intel"} ${chips[n % chips.length]}`), ...kit({ row, on, sticks: n % 7 === 0 ? 4 : 2 })]) };
  }
};

describe("any PC", () => {
  it("never goes under the standard's floors or a tick past what the kit was tested at, and never over the profile's voltage", () => {
    let tries = 0;
    for (const { row, pc } of every()) {
      const [cl, rcd, rp, ras] = row[2].split("-").map(Number), mts = Number(row[1].split("-")[1]), was = 2000 / mts, need = row[1].startsWith("DDR5") ? 295 : 350;
      for (const { id, timings: t } of memoryTries({ ...pc, ramTimings: row[2] })) {
        tries++;
        const now = 2000 / t.mts;
        expect(t.rc).toBeGreaterThanOrEqual(t.ras + t.rp);
        // A hair under a whole tick rounds down by JEDEC's own rule: 2.5% of a tick, or 0.3% of the time on DDR5.
        expect(t.rfc! * now).toBeGreaterThanOrEqual(need * 0.997 - now * 0.026);
        expect(t.volts).toBe(row[5]);
        if (t.ddr === 5) expect(t.cl % 2).toBe(0);
        if (id === "faster") {
          expect(t.mts / mts).toBeLessThan(1.12);
          for (const [n, tested] of [[t.cl, cl], [t.rcd, rcd], [t.rp, rp], [t.ras, ras]]) expect(n * now).toBeGreaterThanOrEqual(tested * was * 0.997 - now * 0.026);
        } else {
          expect([t.mts, t.ras]).toEqual([mts, ras]);
          expect([rcd - t.rcd, rp - t.rp]).toEqual([1, 1]);
          expect(cl - t.cl).toBeLessThanOrEqual(2);
        }
      }
      for (const a of adviceFor(pc)) if (a.part === "ram" && isChange(a)) for (const s of a.set) for (const v of s.to.matchAll(/(\d\.\d+) V/g)) expect(Number(v[1])).toBeLessThanOrEqual(row[5]);
    }
    expect(tries).toBeGreaterThan(300);
  });
  it("keeps every piece short, sourced, tested and undoable", () => {
    const problems = new Set<string>(), seen = new Set<string>();
    for (const { pc } of every()) for (const a of adviceFor(pc)) { seen.add(a.id); for (const p of adviceProblems(a)) problems.add(p); }
    for (const pc of [input(owner), input(oldRaptor), input(x3dExpoOff), input(owner, { events: [blueScreen(DAY)] }), input(owner, { tests: [loadTest(3700, 65, 62)] })]) for (const a of adviceFor(pc)) for (const p of adviceProblems(a)) problems.add(p);
    expect([...problems]).toEqual([]);
    expect(seen.size).toBeGreaterThan(12);
  });
  it("cites only pages a rule book lists as read", () => {
    const pages = new Set([...RULE_BOOKS.flatMap((b) => Object.values(b.sources).map((s) => s.url)), ...Object.values(CHIPSETS).map((c) => c.url)]);
    for (const b of RULE_BOOKS) for (const s of Object.values(b.sources)) { expect(s.url).toMatch(/^https:\/\//); expect(s.read).toMatch(/^2026-\d\d-\d\d$/); expect(s.what).not.toBe(""); }
    const other = new Set<string>();
    for (const { pc } of every()) for (const a of adviceFor(pc)) for (const s of a.basis) if ("url" in s && !pages.has(s.url)) other.add(s.url);
    // The board makers' BIOS guides and AMD's page for each processor are in their own tables.
    expect([...other].filter((u) => !/BIOS|bios|\/products\/processors\/desktops\/ryzen\//.test(u))).toEqual([]);
  });
});
