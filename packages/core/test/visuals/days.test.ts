import { describe, expect, it } from "vitest";
import { buildVisual, visualText, type ColumnsVisual, type VisualData, type VisualInput } from "../../src";
import { at, NOW, pcData, windows } from "./pc";

async function shown(input: VisualInput, d: VisualData) {
  const built = await buildVisual(input, d);
  if ("none" in built) throw new Error(built.none);
  return { v: built.visual as ColumnsVisual, says: built.says };
}
const why = async (input: VisualInput, d: VisualData) => { const b = await buildVisual(input, d); return "none" in b ? b.none : "drew something"; };
const play = (gpu = 70, game = "League of Legends") => ({ busy: true, game, gpu, cpu: 60 });
const values = (v: ColumnsVisual) => v.cols.map((c) => c.v);
const ago = (n: number) => new Date(NOW - n * 864e5).toISOString();

describe("play by day", () => {
  const points = [
    ...windows("2026-11-13T10:00", "2026-11-13T12:00"),
    ...windows("2026-11-14T22:00", "2026-11-15T01:30", play()),
    ...windows("2026-11-16T18:00", "2026-11-16T20:00", play()),
    ...windows("2026-11-17T09:00", "2026-11-17T10:00"),
  ];

  it("gives a late night to the day it started in, and a day with no readings nothing", async () => {
    const { v, says } = await shown({ what: "days", of: "play" }, await pcData({ points }));
    expect(v.cols.map((c) => c.t)[0]).toBe(at("2026-11-11T00:00"));
    expect(values(v)).toEqual([null, null, 0, 3.5, null, 2, 0]);
    expect(v.lead).toBe(3);
    expect(says).toContain("Sun, Nov 15: no readings");
    expect(says).toContain("By game: League of Legends 5.5 hours.");
  });

  it("counts the person's own days, not the server's", async () => {
    const { v } = await shown({ what: "days", of: "play" }, await pcData({ points: windows("2026-11-17T04:00", "2026-11-17T06:00", play()), timeZone: "America/Los_Angeles" }));
    expect(v.cols.at(-2)).toEqual({ t: at("2026-11-16T08:00"), v: 2 });
    expect(v.cols.at(-1)?.v).toBeNull();
  });

  it("looks back 7, 14 or 30 days", async () => {
    const d = await pcData({ points });
    for (const [back, n] of [[3, 7], [7.5, 7], [10, 14], [20, 30], [90, 30]]) expect((await shown({ what: "days", of: "play", from: ago(back) }, d)).v.cols).toHaveLength(n);
  });

  it("says when nothing was played, and how much of the time Rig saw", async () => {
    expect(await why({ what: "days", of: "play" }, await pcData({ points: windows("2026-11-16T10:00", "2026-11-16T12:00") }))).toBe("Rig didn't see a game running in the last 7 days. Rig only has readings from 1 of those days.");
    expect(await why({ what: "days", of: "play" }, await pcData())).toMatch(/no readings from the last 7 days/);
  });
});

describe("crashes by day", () => {
  const event = (t: string, over: object) => ({ t: at(t), log: "System", level: "critical", message: "", ...over });
  const blue = (t: string) => event(t, { kind: "crash", source: "Microsoft-Windows-WER-SystemErrorReporting", id: 1001 });
  const cut = (t: string, facts = {}) => event(t, { kind: "shutdown", source: "Microsoft-Windows-Kernel-Power", id: 41, facts });
  const app = (t: string) => event(t, { kind: "crash", log: "Application", source: "Application Error", id: 1000, message: "Faulting application name: Discord.exe, version: 1" });
  const update = (t: string) => event(t, { kind: "change", level: "info", source: "Microsoft-Windows-WindowsUpdateClient", id: 19 });
  const log = (...events: object[]) => pcData({ events: events as VisualData["events"] });

  it("lists a few by when and what each was: a blue screen and its shutdown once, and no apps", async () => {
    const built = await buildVisual({ what: "days", of: "crashes", from: ago(6) }, await log(blue("2026-11-16T10:00"), cut("2026-11-16T10:01"), cut("2026-11-16T18:00"), app("2026-11-15T12:00"), update("2026-11-13T12:00")));
    if ("none" in built || built.visual.kind !== "events") throw new Error("no list");
    const { visual: v, says } = built;
    expect(v.rows.map((r) => [r.title, r.lead])).toEqual([["Windows crashed (blue screen)", undefined], [expect.stringMatching(/shut|power/i), true]]);
    expect(v.note).toBe("Windows' log only goes back to Fri, Nov 13.");
    expect(says).toContain("In all: 2 in the last 7 days, of them blue screens: 1. Apart from these, Windows logged once that an app crashed");
  });

  it("counts many by the day, and knows nothing of the days before the log begins", async () => {
    const many = Array.from({ length: 9 }, (_, i) => blue(`2026-11-16T${String(8 + i).padStart(2, "0")}:30`));
    const { v } = await shown({ what: "days", of: "crashes", from: ago(6) }, await log(...many, update("2026-11-13T12:00")));
    expect(values(v)).toEqual([null, null, null, 0, 0, 9, 0]);
    expect(v.sum).toBe(9);
  });

  it("doesn't count one the person explained", async () => {
    expect(await why({ what: "days", of: "crashes" }, await log(cut("2026-11-16T18:00", { explained: "power" }), update("2026-11-01T12:00")))).toBe("Windows logged no blue screens or sudden shutdowns since Sun, Nov 1, as far back as its log goes.");
  });

  it("doesn't take a log it never read for a month without a crash", async () => {
    expect(await why({ what: "days", of: "crashes" }, await pcData())).toMatch(/hasn't read Windows' event log/);
  });
});

describe("heat by day", () => {
  const days = (from: number, to: number, gpu: (d: number) => number) => Array.from({ length: to - from }, (_, i) => {
    const d = String(from + i).padStart(2, "0");
    return windows(`2026-11-${d}T18:00`, `2026-11-${d}T20:00`, play(gpu(from + i)));
  }).flat();

  it("gives each day's hottest, and says whether the same game runs hotter than it did", async () => {
    const points = days(4, 18, (d) => (d === 12 ? 84 : d < 11 ? 70 : 75));
    const { v } = await shown({ what: "days", of: "heat" }, await pcData({ points }));
    expect(v.title).toBe("Graphics card, hottest each day");
    expect(values(v)).toEqual([70, 70, 70, 70, 70, 70, 70, 75, 84, 75, 75, 75, 75, 75]);
    expect(v.lead).toBe(8);
    expect(v.note).toBe("In League of Legends, it was mostly 75°C in the last 7 days and 70°C in the 7 days before.");
    expect(visualText(v, { unit: "f", now: NOW })).toContain("mostly 167°F in the last 7 days and 158°F");
  });

  it("says nothing of a trend it can't compare fairly", async () => {
    const { v, says } = await shown({ what: "days", of: "heat" }, await pcData({ points: days(12, 18, () => 75) }));
    expect(v.note).toBeUndefined();
    expect(says).toContain("wasn't enough of the same use");
    expect(await why({ what: "days", of: "heat" }, await pcData({ points: days(16, 17, () => 75) }))).toMatch(/from only one of the last 14 days/);
  });
});

describe("starts of Windows", () => {
  const withBoots = async (boots?: { t: number; ms: number; mainMs?: number }[]) => { const d = await pcData(); return { ...d, facts: { ...d.facts!, boots } }; };
  const boot = (t: string, mainMs?: number) => ({ t: at(t), ms: 42_000, ...(mainMs ? { mainMs } : {}) });

  it("gives each start's time to the desktop, oldest first, the last one leading", async () => {
    const { v, says } = await shown({ what: "days", of: "starts" }, await withBoots([boot("2026-11-17T08:00", 31_000), boot("2026-11-16T08:00", 19_000), boot("2026-11-15T08:00", 18_000)]));
    expect(v).toMatchObject({ each: "start", unit: "seconds", lead: 2, title: "Time to reach the desktop, each start" });
    expect(values(v)).toEqual([18, 19, 31]);
    expect(says).toContain("The last start: 31 s. The ones before it, usually: 19 s.");
  });

  it("compares whole starts when one has no time to the desktop", async () => {
    expect(values((await shown({ what: "days", of: "starts" }, await withBoots([boot("2026-11-17T08:00"), boot("2026-11-16T08:00", 19_000)]))).v)).toEqual([42, 42]);
  });

  it("says when Windows timed too few, or Rig can't see them", async () => {
    expect(await why({ what: "days", of: "starts" }, await withBoots([boot("2026-11-17T08:00", 19_000)]))).toMatch(/timed only one start/);
    expect(await why({ what: "days", of: "starts" }, await withBoots(undefined))).toMatch(/can't see how long Windows takes to start/);
  });
});

it("names what it can count when asked for something else", async () => {
  const built = await buildVisual({ what: "days", of: "constructor" }, await pcData());
  expect(built).toMatchObject({ hint: "of must be one of: play, crashes, heat, starts." });
});
