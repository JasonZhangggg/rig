// Edges of the before-and-after: a start that began before the change, desktop time against whole start time, and
// time after Windows put the change back.
import { describe, expect, it } from "vitest";
import { measureChange, recipeCommand, recipeOf, type BootTime, type Change, type Command, type HistoryPoint } from "../src";

const H = 3_600_000, D = 24 * H, M = 60_000;
const at = Date.parse("2026-11-20T12:00:00Z");
const recipe = (id: string, value: string) => recipeCommand({ kind: "recipe", id, params: { [Object.keys(recipeOf(id)!.params)[0]]: value } }) as Command;
const c = { id: "c1", machineId: "pc", at: new Date(at).toISOString(), title: "t", by: "you", status: "applied", why: "", diff: [], result: "", tier: 2,
  applied: [{ step: { kind: "command", cmd: recipe("sysMain", "off") }, undo: {}, rows: [] }] } as unknown as Change;
function windows(from: number, hours: number, mem: number, cpuLoad: number): HistoryPoint[] {
  return Array.from({ length: hours * 6 }, (_, i) => ({ t: from + i * 600_000, cpu: 50, gpu: 40, busy: false, mem, cpuLoad }));
}

describe("before and after: boot that started before the change", () => {
  it("is not the first start after the change", () => {
    // The session the change was made in: Windows started a minute before it and finished timing the start (3 minutes in
    // all, with the time after the desktop showed) a couple of minutes after it.
    const pre: BootTime = { t: at + 2 * M, ms: 3 * M, mainMs: 40_000 };
    const boots = [{ t: at - 3 * D, ms: 90_000, mainMs: 40_000 }, { t: at - 2 * D, ms: 90_000, mainMs: 40_000 }, pre,
      { t: at + 1 * D, ms: 70_000, mainMs: 20_000 }, { t: at + 2 * D, ms: 70_000, mainMs: 20_000 }];
    // Same session keeps going 10 h with the change not yet in effect (mem 60), real after-restart sessions at mem 50.
    const h = [...windows(at - 3 * D, 10, 60, 9), ...windows(at + 2 * M, 10, 60, 9), ...windows(at + D, 2, 50, 9), ...windows(at + 2 * D, 2, 50, 9)];
    const m = measureChange(c, h, boots, at + 3 * D);
    // A restart-only change: the after side should start at the first start that began after `at`.
    expect(m).toMatchObject({ status: "done", lines: [{ key: "memory", before: 60, after: 50 }, { key: "cpu" }, { key: "boot", before: 40_000, after: 20_000 }] });
  });
});

describe("before and after: desktop time and whole time mixed", () => {
  it("doesn't compare whole start time before with desktop time after", () => {
    // Nothing changed: every start took 60 s in all, 25 s to the desktop. Before, Windows' records lacked the desktop part.
    const boots: BootTime[] = [{ t: at - 3 * D, ms: 60_000 }, { t: at - 2 * D, ms: 60_000 },
      { t: at + D, ms: 60_000, mainMs: 25_000 }, { t: at + 2 * D, ms: 60_000, mainMs: 25_000 }];
    const h = [...windows(at - 3 * D, 10, 55, 9), ...windows(at + D, 10, 55, 9)];
    const m = measureChange(c, h, boots, at + 3 * D);
    expect(m).toMatchObject({ verdict: "same" });
  });
});

describe("before and after: change Windows put back", () => {
  it("doesn't count time after an update put the change back", () => {
    // No timed starts. Lighter for two days, then a Windows update put it back (drift note on the change) and memory is as before.
    const drifted = { ...c, drift: { at: new Date(at + 2 * D).toISOString(), build: "26100.3000", steps: [{ undoId: "u", back: ["SysMain"], changed: [] }] } } as Change;
    // In effect from at+1d (no timed starts) to the update at at+2d: 4 h at 50%. Then put back: 4 h a day at 60% for five days.
    const h = [...windows(at - 3 * D, 10, 60, 9), ...windows(at + D, 4, 50, 9), ...[2, 3, 4, 5, 6].flatMap((d) => windows(at + d * D + H, 4, 60, 9))];
    const m = measureChange(drifted, h, undefined, at + 7 * D);
    expect(m).toMatchObject({ status: "done", verdict: "lighter" });
  });
});

describe("before and after: the website's whole-number readings", () => {
  it("measure the same as the app's, and rounding alone never makes a difference", () => {
    // The server keeps memory and processor as whole numbers. 4.4 -> 5.6 and 50.4 -> 51.5 are under the noise on both.
    const raw = [...windows(at - 3 * D, 10, 50.4, 4.4), ...windows(at + 2 * D, 10, 51.5, 5.6)];
    const site = raw.map((p) => ({ ...p, mem: Math.round(p.mem!), cpuLoad: Math.round(p.cpuLoad!) }));
    const app = measureChange(c, raw, undefined, at + 3 * D);
    expect(app).toMatchObject({ status: "done", verdict: "same" });
    expect(measureChange(c, site, undefined, at + 3 * D)).toEqual(app);
  });
});
