// Made-up PCs whose facts are missing, zero, huge or in another unit, and whole PCs put together at random: whatever Rig
// reads, its advice stays inside what the parts were made for and never says two things at once.
import { describe, expect, it } from "vitest";
import { adviceForAsk, dialOf, dialTo, isChange, keyOf, settingSteps, startOf, tuningOf, typedFor, type AdviceChange, type AdviceInput, type Reading, type UnitFacts } from "../src";
import { profilesOf } from "../src/advice/timings";
import { adviceProblems } from "./adviceCheck";
import { NOW, week, type Play } from "./fixtures/adviceLog";
import { board, cpu, input, kit, oldRaptor, owner, x3dExpoOff, type Row } from "./fixtures/advicePcs";
import { duty, ownerPlay, ownerUnits, ownerVolts } from "./fixtures/ownerWeek";

const rolls = (seed: number) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const ROWS: Row[] = [
  ["XMP 1", "DDR4-2666", "16-18-18-38", 56, 467, 1.2], ["XMP 1", "DDR4-3000", "15-17-17-35", 52, 525, 1.35], ["XMP 1", "DDR4-3600", "17-19-19-39", 58, 630, 1.35], ["XMP 1", "DDR4-4400", "19-26-26-46", 72, 770, 1.5],
  ["EXPO 1", "DDR5-5600", "36-36-36-76", 112, 826, 1.25], ["EXPO 1", "DDR5-6000", "30-38-38-96", 134, 885, 1.35], ["XMP 1", "DDR5-7200", "34-45-45-115", 160, 1062, 1.4], ["XMP 1", "DDR4-3200", "9-1-1-2", 3, 1, 1.35],
];
const CPUS: [string, string, string][] = [
  ["Intel Core i7-9700K", "Intel Z370", "DDR4"], ["Intel Core i5-11600K", "Intel B560", "DDR4"], ["Intel Core i5-12600K", "Intel B660", "DDR4"], ["Intel Core i9-14900K", "Intel Z790", "DDR5"], ["Intel Core i5-12400", "Intel H610", "DDR5"], ["Intel Core Ultra 7 265K", "Intel Z890", "DDR5"],
  ["AMD Ryzen 7 3700X", "AMD B450", "DDR4"], ["AMD Ryzen 7 5800X3D", "AMD B550", "DDR4"], ["AMD Ryzen 5 5600X", "AMD X570", "DDR4"], ["AMD Ryzen 7 7800X3D", "AMD A620", "DDR5"], ["AMD Ryzen 9 9950X", "AMD X870E", "DDR5"], ["Something Else 9000", "Unknown", "DDR4"],
];
const MAKERS = ["Micro-Star International Co., Ltd.", "ASUSTeK COMPUTER INC.", "Gigabyte Technology Co., Ltd.", "ASRock", "NZXT", "Dell Inc."];
const ODD = [undefined, 0, -1, 1, 4095, 1e9, 1350, "", "N/A", "4095 W", false, true];

function* pcs(n: number, seed: number): Generator<{ i: AdviceInput; say: string }> {
  const roll = rolls(seed), any = <T,>(xs: readonly T[]) => xs[Math.floor(roll() * xs.length)], between = (a: number, b: number) => Math.round(a + roll() * (b - a));
  for (let k = 0; k < n; k++) {
    const [name, chip, type] = any(CPUS), row = any(ROWS.filter((r) => r[1].startsWith(type))), sticks = any([1, 2, 2, 2, 4, 8]);
    let units: UnitFacts[] = roll() < 0.4 ? structuredClone(any([owner, ownerUnits, x3dExpoOff, oldRaptor])) : [
      cpu(name, { unlocked: any(["Multiplier unlocked", "Multiplier locked"]), turboRatios: "47x with 1 core, 43x with 5 to 8", microcode: "0x12F", signature: "000B0671", tjmax: any([95, 100]), tdp: 95, pl1: any([95, 125, 4095]), pl2: any([125, 253, 4095]) }),
      board(any(MAKERS), "Board", chip, roll() < 0.2 ? { biosDate: "2022-10-01" } : {}), ...kit({ row, sticks, on: roll() < 0.7, alike: roll() < 0.85, others: any([row, any(ROWS.filter((r) => r[1].startsWith(type)))]), facts: { "ram.cr": any(["1T", "2T", undefined]) as string } }),
      ...ownerUnits.filter((u) => ["gpu", "fans", "psu", "display", "ssd", "network", "windows"].includes(u.part)),
    ];
    if (roll() < 0.2) units = [...units, ...units.filter((u) => u.part === "gpu").map((u) => ({ ...u, id: `${u.id}#2`, main: false }))];
    // Some facts gone, or not what they should be.
    if (roll() < 0.7) units = units.map((u) => ({ ...u, facts: Object.fromEntries(Object.entries(u.facts).flatMap(([id, v]) => [[id, roll() < 0.08 ? any<unknown>(ODD) : v]]).filter(([, v]) => v !== undefined)) as UnitFacts["facts"] }));
    const card = units.find((u) => u.part === "gpu")?.name ?? "None", stops = between(20, 45); let turn = 0;
    const play: Play = {
      ...ownerPlay, card, gpu: { rest: [between(25, 40), between(40, 55)], game: [between(50, 70), between(70, 84)], peak: between(60, 95) }, cpuHeat: { rest: [between(25, 40), between(40, 50)], game: [between(50, 70), between(70, 85)], peak: between(60, 100) },
      watts: { card: [between(20, 200), between(200, 230)], cpu: [between(20, 60), between(60, 200)] }, cardDuty: duty([45, between(0, 40)], [83, between(60, 100)]),
      fans: [{ name: "CPU Fan", duty: ({ cpu: t }) => duty([40, between(25, 30)], [85, 90])(t), rpm: (d) => (d < stops && turn++ % 3 ? 0 : d * 16) }, { name: "Fan #1", duty: ({ cpu: t }) => duty([40, 20], [80, 70])(t), rpm: (d) => (d < stops ? 0 : d * 16) }, { name: "Pump Fan #1", duty: () => 60, rpm: () => 2800 }],
      rest: any([10, 200]), busy: any([10, 200]),
    };
    const i: AdviceInput = {
      ...input(units, {}, roll() < 0.1 ? "laptop" : "tower"), now: NOW, ...(roll() < 0.8 ? week(play) : {}), psuWatts: any([undefined, 0, 300, 450, 750, 99999]), volts: any([undefined, ownerVolts]),
      history: roll() < 0.8 ? Array.from({ length: 200 }, (_, t) => ({ t: NOW - t * 600_000, cpu: between(30, play.cpuHeat.peak), gpu: between(30, play.gpu.peak) })) as unknown as AdviceInput["history"] : undefined,
    };
    if (roll() < 0.3) i.pc.readings = [{ id: "d", part: "ram", name: "DIMM #1", type: "temperature", value: any([45, 88]) }, { id: "s", part: "cpu", name: "Core (SVI2 TFN) SoC", type: "voltage", value: any([1.2, 1.45]) }] as Reading[];
    yield { i, say: `${k} ${name}, ${chip}, ${row[1]} x${sticks}` };
  }
}

describe("on whatever PC", () => {
  it("stays inside what the parts were made for, and no two pieces undo each other", () => {
    for (const { i, say } of pcs(400, 7)) {
      const { advice, shut } = tuningOf(i), of = (id: string) => advice.find((a): a is AdviceChange => a.id === id && isChange(a)), keys = advice.map(keyOf);
      expect(advice.flatMap(adviceProblems), say).toEqual([]);
      expect(new Set(keys).size, say).toBe(keys.length);
      expect(adviceForAsk(advice, shut), say).not.toMatch(/NaN|undefined|Infinity/);
      for (const a of advice.filter(isChange)) {
        const at = a.tool && startOf(a.tool), typed = typedFor(a, at), what = `${a.id} on ${say}`;
        expect(JSON.stringify([typed, settingSteps(a, at)]), what).not.toMatch(/NaN|undefined|Infinity/);
        if (a.risk === "files") expect(a.steps, what).toContain("Back up your files.");
        if (a.tool?.kind === "curve") for (const ps of Object.values(a.tool.curves)) {
          expect(ps.every((p, k) => !k || (p.duty >= ps[k - 1].duty && p.temp > ps[k - 1].temp)), what).toBe(true);
          expect(ps[ps.length - 1].duty, what).toBe(100);
          expect(ps[ps.length - 1].temp, what).toBeLessThan(a.tool.slows);
          expect(ps[0].duty, what).toBeGreaterThan(Math.max(-1, ...a.tool.fans.flatMap((f) => f.dots.filter((d) => !d[2]).map((d) => d[1]))));
          expect(a.tool.fans.some((f) => /pump/i.test(f.name)), what).toBe(false);
        }
        if (a.tool?.kind === "power" && at?.kind === "power") { expect(at.to, what).toBeGreaterThanOrEqual(a.tool.min); expect(at.to, what).toBeLessThan(a.tool.now); }
        if (a.id === "mem.tighter" || a.id === "mem.faster") {
          // The list, the drawing and the card for a phone give one set of figures.
          const w = Object.fromEntries(typed.map((x) => [x.what, x.to])), p = profilesOf(i.pc.units!.find((u) => u.kind === "stick")!);
          expect(a.set.find((s) => s.what === "Timings")!.to, what).toBe(`${w.tCL}-${w.tRCD}-${w.tRP}-${w.tRAS}`);
          if (w.Voltage) expect(p.some((x) => x.volts && parseFloat(w.Voltage) <= x.volts), what).toBe(true);
        }
        const dial = dialOf(a.tool);
        if (dial) for (const s of [...dial.stops, dial.from, dial.to]) expect(JSON.stringify(typedFor(a, dialTo(a.tool!, s))), what).not.toMatch(/NaN|undefined/);
      }
      const first = (id: string, held: string[]) => { if (of(id)) for (const x of held) expect(of(x), `${id} beside ${x} on ${say}`).toBeUndefined(); };
      first("psu.room", ["cpu.power", "cpu.pbo", "cpu.clock"]);
      for (const id of ["mem.heat", "mem.volts", "bios.soc"]) first(id, ["mem.tighter", "mem.faster", "mem.cr", "mem.sync", "mem.gear"]);
      first("screen.refresh", ["gpu.cap"]);
    }
  }, 60000);
});
