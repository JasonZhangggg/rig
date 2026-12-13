import { describe, expect, it } from "vitest";
import { bootLine, bootSummary, bootsBetween, buildPC, durationWords, findings, type BootTime, type SystemFacts } from "../src";
import { fixtures, simulate } from "../src/demo";

const atlas = () => structuredClone(fixtures.atlas.inv);
const facts = (): SystemFacts => structuredClone(fixtures.atlas.facts);
const at3am = Date.UTC(2026, 10, 17, 3, 0);
const day = 86_400_000;
const boot = (daysAgo: number, ms: number, mainMs?: number): BootTime => ({ t: at3am - daysAgo * day, ms, ...(mainMs != null ? { mainMs } : {}) });

describe("start-up times", () => {
  it("reads the usual start from the middle of the last five, so one slow start after an update doesn't count", () => {
    const s = bootSummary([boot(0, 40_000, 18_000), boot(1, 120_000, 70_000), boot(2, 42_000, 19_000), boot(3, 41_000, 18_500), boot(4, 39_000, 17_000), boot(9, 300_000, 200_000)])!;
    expect(s).toMatchObject({ typicalMs: 41_000, typicalDesktopMs: 18_500, count: 5 });
    expect(s.last.t).toBe(at3am);
  });

  it("puts the newest first whatever order Windows gave", () => {
    expect(bootSummary([boot(3, 50_000), boot(0, 30_000)])!.last.ms).toBe(30_000);
  });

  it("has nothing to say with no timed starts", () => {
    expect(bootSummary(undefined)).toBeUndefined();
    expect(bootSummary([])).toBeUndefined();
    expect(bootSummary([{ t: at3am, ms: 0 }])).toBeUndefined();
  });

  it("says the time in plain words", () => {
    expect(durationWords(1_000)).toBe("1 second");
    expect(durationWords(38_400)).toBe("38 seconds");
    expect(durationWords(72_000)).toBe("1 minute 12 seconds");
    expect(durationWords(120_000)).toBe("2 minutes");
    expect(durationWords(14 * 60_000 + 20_000)).toBe("14 minutes");
    expect(bootLine(bootSummary([boot(0, 40_000, 18_000)])!)).toBe("Windows usually takes 18 seconds to reach the desktop");
    expect(bootLine(bootSummary([boot(0, 40_000)])!)).toBe("Windows usually takes 40 seconds to start");
  });

  it("finds the starts in a window of time", () => {
    const list = [boot(0, 1), boot(2, 2), boot(5, 3)];
    expect(bootsBetween(list, at3am - 3 * day, at3am).map((b) => b.ms)).toEqual([2]);
  });

  it("carries the usual start on the PC view", () => {
    const f = facts();
    f.boots = [boot(0, 40_000, 18_000)];
    expect(buildPC(atlas(), simulate(atlas(), at3am), f).settings!.boot).toMatchObject({ typicalMs: 40_000, typicalDesktopMs: 18_000 });
    delete f.boots;
    expect(buildPC(atlas(), simulate(atlas(), at3am), f).settings!.boot).toBeUndefined();
  });

  it("raises the startup finding when most starts take 45 seconds or more to reach the desktop, with few startup apps", () => {
    const f = facts();
    f.startupApps = [];
    f.boots = [boot(0, 90_000, 52_000), boot(1, 95_000, 55_000), boot(2, 60_000, 30_000)];
    const s = findings({ inv: atlas(), snap: simulate(atlas(), at3am), facts: f }).find((i) => i.id === "startup")!;
    expect(s.title).toBe("Windows usually takes 52 seconds to reach the desktop");
    expect(s.evidence?.[0]).toBe("Windows usually takes 52 seconds to reach the desktop, from the last 3 starts Windows timed");
    f.boots = [boot(0, 40_000, 18_000)];
    expect(findings({ inv: atlas(), snap: simulate(atlas(), at3am), facts: f }).some((i) => i.id === "startup")).toBe(false);
  });
});
