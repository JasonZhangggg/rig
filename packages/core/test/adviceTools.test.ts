// The settings a person can move on the Tuning tab: whatever they do, a value stays inside what the part takes, and what
// to type is always what's on the page. Then the run of one change, across a restart.
import { describe, expect, it } from "vitest";
import {
  adviceFor, adviceForAsk, cleanRuns, dialOf, dialSays, dialTo, inBios, isChange, keptAt, keyOf, memoryAt, movePoint, nextStep, nowLine, powerAt, readBack, retyped, rpmFor, runSteps, runWords, settingSteps, standsAt, startOf, startRun,
  testedSince, timingsAt, tuningOf, typedFor, voltsAt, wentWrong, type AdviceChange, type AdviceInput, type CurvePoint, type CurveTool, type MemoryTool, type NonEmpty, type PowerTool, type Tool, type ToolAt, type UnitFacts, type VoltsTool,
} from "../src";
import { NOW, week } from "./fixtures/adviceLog";
import { changed, input, kit, owner, x3dExpoOff, board, cpu, withFacts, type Row } from "./fixtures/advicePcs";
import { duty, ownerPlay, ownerVolts, ownerWeek } from "./fixtures/ownerWeek";

const find = (i: AdviceInput, id: string): AdviceChange => { const a = adviceFor(i).find((x) => x.id === id); if (!a || !isChange(a)) throw new Error(`${id} isn't a change here: ${a?.state}`); return a; };
const toolOf = <K extends Tool["kind"]>(a: AdviceChange, kind: K) => { if (a.tool?.kind !== kind) throw new Error(`${a.id} has no ${kind} tool`); return a.tool as Extract<Tool, { kind: K }>; };
const typed = (a: AdviceChange, at?: ToolAt) => typedFor(a, at ?? (a.tool && startOf(a.tool))).map((t) => `${t.on ? "* " : ""}${t.what} ${t.now ? `${t.now} -> ` : ""}${t.to}`);
/** The same numbers each run. */
const dice = (seed = 7) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe("memory", () => {
  const a = find(ownerWeek(), "mem.tighter"), t = toolOf(a, "memory");
  it("starts a tick tighter on the owner's kit, and says every value to type", () => {
    expect(typed(a)).toEqual(["Memory speed 3000 -> 3000", "tCL 15 -> 15", "* tRCD 17 -> 16", "* tRP 17 -> 16", "tRAS 35 -> 35", "* tRC 52 -> 51", "tRFC 525 -> 525", "Voltage 1.35 V -> 1.35 V"]);
    expect(standsAt(a, startOf(t))).toEqual({ say: "Start here", start: true });
  });
  it("offers a speed under, today's and the next one up, and warns of two changes at once", () => {
    expect(t.speeds.map((s) => s.mts)).toEqual([2933, 3000, 3200]);
    expect(typed(a, memoryAt(t, 3200, 0))[0]).toBe("* Memory speed 3000 -> 3200");
    expect(standsAt(a, memoryAt(t, 3200, 1))).toEqual({ say: "Two changes at once. Test 3200 first", look: true });
    expect(standsAt(a, memoryAt(t, 3000, 0))?.say).toBe("What you run now");
    expect(standsAt(a, memoryAt(t, 3000, 2))?.say).toBe("After 1 tighter passes the test");
  });
  it("shows the profile against what runs without it, as the one switch it is", () => {
    const off = find(input(x3dExpoOff), "mem.profile");
    expect(typed(off)).toEqual(["* Memory speed 4800 MT/s -> EXPO 1, 6000 MT/s"]);
    expect(toolOf(off, "memory").speeds.map((s) => s.steps.length)).toEqual([1, 1]);
  });
  it("never leaves the chips' own limits, whatever speed or tightness is asked for", () => {
    const KITS: Row[] = [...[2400, 3000, 3200, 3600].flatMap((mts) => [14, 15, 18].map((cl): Row => ["XMP 1", `DDR4-${mts}`, `${cl}-${cl + 2}-${cl + 2}-${2 * cl + 6}`, 3 * cl + 8, Math.ceil((350 * mts) / 2000), 1.35])),
      ...[5200, 5600, 6000, 6400].flatMap((mts) => [28, 32, 40].map((cl): Row => ["XMP 1", `DDR5-${mts}`, `${cl}-${cl + 6}-${cl + 6}-${2 * cl + 16}`, 3 * cl + 22, Math.ceil((295 * mts) / 2000), 1.35]))];
    const roll = dice();
    let looked = 0;
    for (const row of KITS) for (const [name, maker, chipset] of [["Intel Core i7-9700", "ASRock", "Intel Z390"], ["Intel Core i9-14900K", "ASUSTeK COMPUTER INC.", "Intel Z790"], ["AMD Ryzen 5 5600X", "Gigabyte Technology Co., Ltd.", "AMD B550"], ["AMD Ryzen 7 7800X3D", "Micro-Star International Co., Ltd.", "AMD B650"]] as const) {
      const cas = Array.from({ length: 12 }, (_, i) => Number(row[2].split("-")[0]) - 4 + i), four = roll() < 0.2;
      const units = [cpu(name, { microcode: "0x12F", signature: "000B0671" }), board(maker, "Board", chipset), ...kit({ row, cas, sticks: four ? 4 : 2 })];
      for (const x of adviceFor({ ...input(units), ramTimings: row[2] })) {
        if (!isChange(x) || x.tool?.kind !== "memory") continue;
        const m: MemoryTool = x.tool, own = m.speeds.find((s) => s.mts === m.now.mts)!.steps[0], ns = 2000 / own.mts;
        for (let i = 0; i < 40; i++) {
          const at = memoryAt(m, 1000 + roll() * 9000, Math.round(roll() * 12 - 4)), got = timingsAt(m, at), tick = 2000 / got.mts;
          looked++;
          expect(cas).toContain(got.cl);
          expect(got.volts).toBe(row[5]);
          expect(got.rc).toBeGreaterThanOrEqual(got.ras + got.rp);
          expect((got.ras - got.rcd) * tick).toBeGreaterThanOrEqual(7.5);
          expect(got.rfc! * tick).toBeGreaterThanOrEqual((got.ddr === 5 ? 295 : 350) * 0.997 - tick * 0.026);
          // A tick at most under the time the maker tested, two for the column where only even ones count.
          for (const k of ["rcd", "rp", "ras"] as const) expect(got[k] * tick).toBeGreaterThanOrEqual(own[k] * ns * 0.997 - tick * 1.03);
          expect(got.cl * tick).toBeGreaterThanOrEqual(own.cl * ns * 0.997 - tick * 2.03);
          if (four) expect(got.mts).toBeLessThanOrEqual(own.mts);
          for (const line of typedFor(x, at)) for (const v of line.to.matchAll(/([\d.]+) V/g)) expect(Number(v[1])).toBeLessThanOrEqual(row[5]);
        }
      }
    }
    expect(looked).toBeGreaterThan(1000);
  });
});

describe("a fan curve", () => {
  const a = find(ownerWeek(), "gpu.fan"), t = toolOf(a, "curve");
  const holds = (p: NonEmpty<CurvePoint>, { floor, full }: CurveTool["limits"]) => {
    p.forEach((x, i) => {
      expect(x.duty).toBeGreaterThanOrEqual(floor);
      expect(x.duty).toBeLessThanOrEqual(100);
      if (i) { expect(x.duty).toBeGreaterThanOrEqual(p[i - 1].duty); expect(x.temp).toBeGreaterThan(p[i - 1].temp); }
    });
    expect(p[p.length - 1].duty).toBe(100);
    expect(p[p.length - 1].temp).toBeLessThanOrEqual(full);
  };
  it("keeps to its limits however its points are pulled about", () => {
    const roll = dice(11);
    for (const wish of ["quieter", "same", "cooler"] as const) {
      let p = t.curves[wish];
      holds(p, t.limits);
      for (let i = 0; i < 2000; i++) {
        p = movePoint(p, Math.floor(roll() * p.length), { temp: roll() * 160 - 30, duty: roll() * 200 - 50 }, t.limits);
        holds(p, t.limits);
      }
    }
  });
  it("won't go under what the fan was seen turning at, or leave the last point under 100%", () => {
    const p = t.curves.same;
    expect(movePoint(p, 0, { temp: p[0].temp, duty: 0 }, t.limits)[0].duty).toBe(t.limits.floor);
    const last = p.length - 1, end = movePoint(p, last, { temp: 99, duty: 20 }, t.limits)[last];
    expect(end).toEqual({ temp: t.limits.full, duty: 100 });
  });
  it("won't run a card quieter that got near its limit this week, and says why", () => {
    expect(t.notQuieter).toBe("It hit 82°C this week");
    expect(dialOf(t)!.stops).toHaveLength(2);
  });
  it("draws what the fan does now from the log alone, and guesses no speed it never ran at", () => {
    const now = nowLine(t.fans[0].dots);
    expect(now[0].duty).toBe(30);
    expect(now[now.length - 1].temp).toBeLessThanOrEqual(82);
    expect(rpmFor(t.fans[0].dots, 55)).toBe(1650);
    expect(rpmFor(t.fans[0].dots, 90)).toBeUndefined();
  });
  it("says what it is once a point has moved", () => {
    const own = movePoint(t.curves.same, 1, { temp: 60, duty: 48 }, t.limits);
    expect(standsAt(a, { kind: "curve", points: own })?.say).toBe("Your own curve");
    expect(typed(a, { kind: "curve", points: own })).toContain("Point 2 46% -> 60°C 48%");
  });
});

describe("a power limit", () => {
  const a = find(ownerWeek(), "gpu.power"), t = toolOf(a, "power");
  it("stays in the card's own range, in the slider's steps", () => {
    expect([powerAt(t, -5).to, powerAt(t, 1e6).to, powerAt(t, 172).to]).toEqual([t.min, t.max, 170]);
    expect([t.min, t.max]).toEqual([100, 240]);
  });
  it("gives the figure someone measured, a range between two, and nothing outside them", () => {
    expect([175, 200, 110, 100, 240].map((w) => keptAt(t, w))).toEqual(["99%", "99 to 100%", "85%", undefined, undefined]);
    expect(keptAt({ ...t, kept: undefined } as PowerTool, 175)).toBeUndefined();
  });
  it("says the percent and the watts, in the steps too", () => {
    expect(typed(a, powerAt(t, 150))).toEqual(["* Power limit 100% -> 68%", "* In watts 220 W -> 150 W"]);
    expect(settingSteps(a, powerAt(t, 150))[0]).toBe("Set Power Limit to 68%.");
    expect(standsAt(a, powerAt(t, 150))).toEqual({ say: "You'd notice this", look: true });
  });
});

describe("an undervolt", () => {
  it("goes 25 mV down from what this card runs at, then 25 more, and nowhere else", () => {
    const a = find(ownerWeek({ volts: ownerVolts }), "gpu.undervolt"), t = toolOf(a, "volts") as VoltsTool;
    expect(t.stops).toEqual([950, 925]);
    expect([voltsAt(t, 100).to, voltsAt(t, 2000).to]).toEqual([925, 950]);
    expect(typed(a, voltsAt(t, 925))).toEqual(["* Dot at 925 mV", "* Drag it up to 1905 MHz", "* Dots to its right Flat"]);
    expect(settingSteps(a, voltsAt(t, 925))[0]).toContain("925 mV dot up to 1905 MHz");
  });
  it("has no number until Rig has seen the card work, only how far it is", () => {
    expect(adviceFor(ownerWeek()).find((a) => a.id === "gpu.undervolt")).toMatchObject({ state: "waiting", need: "Play for 20 minutes", seen: { have: 0, of: 20 } });
  });
});

describe("every setting on one line", () => {
  it("starts where the advice does, and every stop is one the tool allows", () => {
    for (const a of adviceFor(ownerWeek({ volts: ownerVolts }))) {
      if (!isChange(a) || !a.tool) continue;
      const d = dialOf(a.tool);
      if (!d) continue;
      const near = d.stops.reduce((x, y) => (Math.abs(y - d.start) < Math.abs(x - d.start) ? y : x));
      expect(near, a.id).toBeCloseTo(d.start, 5);
      expect(typedFor(a, dialTo(a.tool, d.start)), a.id).toEqual(typedFor(a, startOf(a.tool)));
      for (const s of d.stops) for (const w of dialSays(a.tool, s)) { expect(w, a.id).not.toMatch(/NaN|undefined/); expect(w.split(" ").length, w).toBeLessThanOrEqual(9); }
    }
  });
  it("reads like this on the owner's PC", () => {
    const said = adviceFor(ownerWeek({ volts: ownerVolts })).flatMap((a) => (isChange(a) && a.tool && dialOf(a.tool) ? [`${a.title}: ${dialSays(a.tool, dialOf(a.tool)!.start).join(", ")}`] : []));
    expect(said).toEqual(["Card fan curve: 55% in games, 100% by 80°C", "Power limit: 175 W, 45 W less heat, 99% speed", "Undervolt: 950 mV, try first", "Tighter timings: 15-16-16-35, 31.3 ns, try first", "One speed up: DDR4-3200, +7% bandwidth"]);
  });
});

describe("the run", () => {
  const faster = find(ownerWeek(), "mem.faster"), HOUR = 36e5;
  const at = (mts: number): Pick<AdviceInput["pc"], "units"> => ({ units: changed(ownerWeek().pc.units as UnitFacts[], "ram", { "ram.speed": mts }) });
  it("goes back up, set, test, keep for memory, and leaves the backup out where no file is at risk", () => {
    expect(runSteps(faster)).toEqual(["back", "set", "test", "keep"]);
    expect(runSteps(find(ownerWeek(), "gpu.power"))).toEqual(["set", "test", "keep"]);
    let r = startRun(faster, startOf(faster.tool!), NOW);
    expect(runWords(r)).toBe("Step 1 of 4");
    r = nextStep(r, NOW + 1);
    expect(runWords(r)).toBe("Step 2 of 4");
    expect(runWords(nextStep(nextStep(nextStep(r, 2), 3), 4))).toBe("Kept");
    expect(runWords(wentWrong(r, 5))).toBe("Go back");
  });
  it("comes back whole after a restart, without its drawing", () => {
    const r = nextStep(startRun(faster, startOf(faster.tool!), NOW), NOW), kept = JSON.stringify([r]);
    expect(kept.length).toBeLessThan(5000);
    expect(cleanRuns(JSON.parse(kept))).toEqual([r]);
    expect(cleanRuns([null, { key: 1 }, "x"])).toEqual([]);
    expect(cleanRuns({})).toEqual([]);
  });
  it("follows the values until they're typed, and not after", () => {
    const t = toolOf(faster, "memory"), r = startRun(faster, startOf(t), NOW), moved = retyped(r, faster, memoryAt(t, 2933, 0));
    expect(moved.typed[0].to).toBe("2933");
    const testing = nextStep(nextStep(moved, NOW), NOW);
    expect(retyped(testing, faster, memoryAt(t, 3200, 0))).toBe(testing);
  });
  it("reads the memory's speed back, and says it when it didn't take", () => {
    const r = nextStep(startRun(faster, startOf(faster.tool!), NOW), NOW);
    expect(readBack(r, at(3200), NOW + HOUR)).toEqual({ took: true, say: "Memory runs at 3200. It took." });
    expect(readBack(r, at(3000), NOW + HOUR)).toEqual({ took: false, say: "Memory still runs at 3000." });
    // Nothing is claimed before the PC has restarted.
    expect(readBack(r, at(3000), NOW - HOUR)).toBeNull();
  });
  it("can't see timings, so says only that the PC started", () => {
    const a = find(ownerWeek(), "mem.tighter"), r = nextStep(startRun(a, startOf(a.tool!), NOW), NOW);
    expect(readBack(r, ownerWeek().pc, NOW + HOUR)).toEqual({ say: "It started. Test it now." });
  });
  it("reads back the card's power limit and Resizable BAR", () => {
    const power = find(ownerWeek(), "gpu.power"), r = startRun(power, startOf(power.tool!), NOW), units = ownerWeek().pc.units as UnitFacts[], card = units[0];
    expect(readBack(r, { units })).toBeNull();
    expect(readBack(r, { units: [withFacts(card, { "gpu.limit.power": 175 }), ...units.slice(1)] })?.say).toBe("Power limit reads 175 W. It took.");
    const bar = startRun(find(ownerWeek(), "bios.rebar"), undefined, NOW);
    expect(readBack(bar, { units }, NOW + HOUR)?.say).toBe("Resizable BAR is still off.");
    expect(readBack(bar, { units: [withFacts(card, { "gpu.rebar.on": true }), ...units.slice(1)] })?.took).toBe(true);
  });
  it("hears of a memory test Windows ran since", () => {
    const r = nextStep(nextStep(startRun(faster, startOf(faster.tool!), NOW), NOW), NOW), event = (t: number, message: string, id: number) => ({ t, log: "System", source: "Microsoft-Windows-MemoryDiagnostics-Results", id, level: "information" as const, kind: "other" as const, message });
    const bad = event(NOW + HOUR, "The Windows Memory Diagnostic tested the computer's memory and detected hardware errors.", 1202);
    expect(testedSince(r, [bad as never])).toEqual({ took: false, say: "Windows' memory test found errors." });
    expect(testedSince(r, [{ ...bad, t: NOW - HOUR } as never])).toBeNull();
  });
  it("knows what's set before Windows starts", () => {
    const on = adviceFor(ownerWeek({ volts: ownerVolts })).filter(isChange).filter(inBios).map((a) => a.id);
    expect(on).toEqual(["mem.tighter", "mem.faster", "bios.rebar"]);
    const calm = { ...ownerPlay, cpuHeat: { ...ownerPlay.cpuHeat, peak: 76 }, gpu: { rest: [36, 41] as [number, number], game: [58, 64] as [number, number], peak: 66 }, fans: ownerPlay.fans!.map((f) => ({ ...f, duty: ({ cpu: c }: { cpu: number }) => duty([40, 40], [80, 90])(c) })) };
    expect(adviceFor(ownerWeek(week(calm))).filter(isChange).filter(inBios).map((a) => a.id)).toContain("fan.curve");
  });
});

describe("for Ask", () => {
  it("has the kit's own timings with the risk and the way back, and nothing else for that part", () => {
    const { advice, shut } = tuningOf(ownerWeek()), said = adviceForAsk(advice, shut, "ram");
    expect(said).toMatch(/Tighter timings: worth a try\. Set: Timings 15-17-17-35 -> 15-16-16-35/);
    expect(said).toMatch(/Can corrupt files.*Undo: Load XMP again/);
    expect(said).not.toContain("Power limit");
    expect(said.length).toBeLessThan(3500);
  });
  it("says why there's none while memory crashes", () => {
    const { advice, shut } = tuningOf(input(owner, { events: [{ t: NOW - 864e5, log: "System", source: "BugCheck", id: 1001, level: "error", kind: "crash", message: "The computer has rebooted from a bugcheck. The bugcheck was: 0x0000001a (0x0, 0x0)." }] }));
    expect(adviceForAsk(advice, shut, "ram")).toMatch(/^No tuning until the memory is clean\.\n\[ram\] Fix memory errors first/);
    expect(adviceForAsk(advice, shut, "ram")).not.toContain("15-16-16-35");
  });
});

it("gives each piece one key, also with two of a part", () => {
  const all = adviceFor(ownerWeek({ volts: ownerVolts })).map(keyOf);
  expect(new Set(all).size).toBe(all.length);
});
