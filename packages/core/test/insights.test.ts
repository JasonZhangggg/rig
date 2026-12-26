import { describe, expect, it } from "vitest";
import { fixedOffset, gameLibrary, insightContext, fanTrend, playOf, playWeek, weekEvenings, weekStory, weekTemps, type HistoryPoint, type InsightContext, type UtcOffset } from "../src";

// New York in November: five hours behind UTC.
const ny = fixedOffset(-300);
/** A local wall-clock time in New York as milliseconds since epoch. */
const at = (local: string) => Date.parse(`${local}:00Z`) + 5 * 36e5;

const ctx = (over: Partial<InsightContext> = {}): InsightContext => ({
  now: at("2026-11-17T20:30"), offset: ny, kind: "tower", limits: { cpu: 95, gpu: 88 }, ...over,
});

/** Ten-minute history windows from one local time up to (not including) another. */
function windows(from: string, to: string, p: Partial<HistoryPoint> = {}): HistoryPoint[] {
  const out: HistoryPoint[] = [];
  for (let t = at(from); t < at(to); t += 10 * 60_000) out.push({ t, cpu: 44, gpu: 36, busy: false, ...p });
  return out;
}
const quietDay = (day: string) => windows(`${day}T08:00`, `${day}T18:00`);
const game = (name: string, gpu: number, cpu = 66) => ({ busy: true, game: name, gpu, cpu, fan: 2000 });

/** Wed 11 to Tue 17 November. The PC was off on Friday. Saturday's session runs past midnight. */
const week: HistoryPoint[] = [
  ...quietDay("2026-11-11"), ...windows("2026-11-11T19:00", "2026-11-11T22:00", game("Cyberpunk 2077", 85, 70)),
  ...quietDay("2026-11-12"), ...windows("2026-11-12T20:00", "2026-11-12T22:00", game("Counter-Strike 2", 72)),
  ...quietDay("2026-11-14"), ...windows("2026-11-14T21:00", "2026-11-15T01:30", game("Baldur's Gate 3", 76)),
  ...quietDay("2026-11-15"),
  ...quietDay("2026-11-16"), ...windows("2026-11-16T20:00", "2026-11-16T21:00", { busy: true, gpu: 55, cpu: 60 }),
  ...quietDay("2026-11-17"), ...windows("2026-11-17T19:00", "2026-11-17T20:30", game("Counter-Strike 2", 74)),
];

const days = ["2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15", "2026-11-16", "2026-11-17"].map((d) => at(`${d}T00:00`));

describe("weekTemps", () => {
  it("gives seven local days ending today, with the graphics card's gaming median and peak on a desktop", () => {
    const w = weekTemps(week, ctx());
    expect(w.subject).toBe("gpu");
    expect(w.days).toEqual([
      { day: days[0], idle: 36, typical: 85, peak: 85, hot: true },
      { day: days[1], idle: 36, typical: 72, peak: 72, hot: false },
      { day: days[2], idle: null, typical: null, peak: null, hot: false },
      { day: days[3], idle: 36, typical: 76, peak: 76, hot: false },
      { day: days[4], idle: 36, typical: 76, peak: 76, hot: false },
      { day: days[5], idle: 36, typical: 55, peak: 55, hot: false },
      { day: days[6], idle: 36, typical: 74, peak: 74, hot: false },
    ]);
    expect(w.peak).toBe(85);
  });

  it("takes the middle reading for idle and typical, so one spike doesn't move them", () => {
    const pts = [
      ...windows("2026-11-17T08:00", "2026-11-17T08:50", { gpu: 40 }),
      ...windows("2026-11-17T08:50", "2026-11-17T09:00", { gpu: 90 }),
      ...windows("2026-11-17T19:00", "2026-11-17T19:40", { busy: true, gpu: 70 }),
      ...windows("2026-11-17T19:40", "2026-11-17T19:50", { busy: true, gpu: 87 }),
    ];
    expect(weekTemps(pts, ctx()).days[6]).toMatchObject({ idle: 40, typical: 70, peak: 90 });
  });

  it("shows only today for a PC Rig met an hour ago", () => {
    const w = weekTemps(windows("2026-11-17T19:30", "2026-11-17T20:30", { cpu: 50, gpu: 41 }), ctx());
    expect(w.days.slice(0, 6).every((d) => d.idle === null && d.typical === null && d.peak === null)).toBe(true);
    expect(w.days[6]).toEqual({ day: days[6], idle: 41, typical: null, peak: 41, hot: false });
  });

  it("describes the processor on a laptop without a graphics card reading", () => {
    const pts = [...windows("2026-11-17T08:00", "2026-11-17T09:00", { cpu: 52, gpu: null }), ...windows("2026-11-17T19:00", "2026-11-17T20:00", { busy: true, cpu: 81, gpu: null })];
    const w = weekTemps(pts, ctx({ kind: "laptop" }));
    expect(w.subject).toBe("cpu");
    expect(w.days[6]).toMatchObject({ idle: 52, typical: 81, peak: 81 });
  });

  it("describes the processor on a desktop that never reported a graphics card", () => {
    expect(weekTemps(windows("2026-11-17T08:00", "2026-11-17T09:00", { gpu: null }), ctx()).subject).toBe("cpu");
  });

  it("is empty for a PC with no history", () => {
    const w = weekTemps([], ctx());
    expect(w.days.map((d) => d.day)).toEqual(days);
    expect(w.days.every((d) => d.peak === null)).toBe(true);
    expect(w.peak).toBeNull();
  });

  it("keeps each day at local midnight across a daylight saving change", () => {
    // New York leaves daylight saving time at 2 AM on 1 November 2026 (06:00 UTC).
    const nyDst: UtcOffset = (t) => (t < Date.parse("2026-11-01T06:00:00Z") ? -240 : -300);
    const w = weekTemps([], { ...ctx(), now: Date.parse("2026-11-03T17:00:00Z"), offset: nyDst });
    expect(w.days.map((d) => new Date(d.day).toISOString())).toEqual([
      "2026-10-28T04:00:00.000Z", "2026-10-29T04:00:00.000Z", "2026-10-30T04:00:00.000Z", "2026-10-31T04:00:00.000Z",
      "2026-11-01T04:00:00.000Z", "2026-11-02T05:00:00.000Z", "2026-11-03T05:00:00.000Z",
    ]);
  });
});

describe("weekEvenings", () => {
  it("finds each evening's sessions, named by game, marked hot or background", () => {
    const e = weekEvenings(week, ctx());
    expect(e.days.map((d) => d.day)).toEqual(days);
    expect(e.days.map((d) => d.sessions.map(({ start, hours, game, kind }) => ({ start, hours, game, kind })))).toEqual([
      [{ start: 1, hours: 3, game: "Cyberpunk 2077", kind: "hot" }],
      [{ start: 2, hours: 2, game: "Counter-Strike 2", kind: "played" }],
      [],
      [{ start: 3, hours: 4.5, game: "Baldur's Gate 3", kind: "played" }],
      [],
      [{ start: 2, hours: 1, game: null, kind: "background" }],
      [{ start: 1, hours: 1.5, game: "Counter-Strike 2", kind: "played" }],
    ]);
    expect(e.hours).toBe(3 + 2 + 4.5 + 1.5);
  });

  it("keeps a session past midnight with the evening it started in", () => {
    const [s] = weekEvenings(week, ctx()).days[3].sessions;
    expect(s.from).toBe(at("2026-11-14T21:00"));
    expect(s.to).toBe(at("2026-11-15T01:30"));
  });

  it("joins busy windows across one quiet window and splits them across two", () => {
    const pts = [
      ...windows("2026-11-16T19:00", "2026-11-16T20:00", game("Hades II", 70)),
      ...windows("2026-11-16T20:10", "2026-11-16T21:00", game("Hades II", 70)),
      ...windows("2026-11-16T21:20", "2026-11-16T22:00", game("Balatro", 60)),
    ];
    const sessions = weekEvenings(pts, ctx()).days[5].sessions;
    expect(sessions.map((s) => [s.start, s.hours, s.game])).toEqual([[1, 2, "Hades II"], [3 + 1 / 3, 2 / 3, "Balatro"]]);
  });

  // A half-hour break was drawn as part of the block and counted in its hours, but not in the day's.
  it("splits a game's block at a break longer than one window, so no break is counted as play", () => {
    const pts = [
      ...windows("2026-11-16T19:00", "2026-11-16T19:40", game("Slay the Spire 2", 50)),
      ...windows("2026-11-16T20:10", "2026-11-16T21:00", game("Slay the Spire 2", 50)),
      ...windows("2026-11-16T22:00", "2026-11-16T22:30", game("Slay the Spire 2", 50)),
    ];
    const e = weekEvenings(pts, ctx());
    expect(e.days[5].sessions.map((s) => [s.start, s.hours, s.game, s.kind])).toEqual([[1, 40 / 60, "Slay the Spire 2", "played"], [2 + 1 / 6, 50 / 60, "Slay the Spire 2", "played"], [4, 0.5, "Slay the Spire 2", "played"]]);
    expect(e.hours).toBeCloseTo(2, 10);
  });

  // One block said 2.4 h, over a day whose total said 1.6 h: the block ran as long as the PC was busy, the game or not.
  it("makes a game's block as long as the game itself, and what kept the PC busy beside it a block of its own", () => {
    const pts = [
      ...windows("2026-11-16T19:00", "2026-11-16T19:50", { busy: true, gpu: 50 }),
      ...windows("2026-11-16T19:50", "2026-11-16T21:30", game("Halo Infinite", 70)),
      ...windows("2026-11-16T21:40", "2026-11-16T22:10", game("Balatro", 50)),
      ...windows("2026-11-16T22:30", "2026-11-16T23:00", game("Balatro", 50)),
    ];
    const e = weekEvenings(pts, ctx());
    expect(e.days[5].sessions.map((s) => [s.game, s.start, s.hours])).toEqual([[null, 1, 50 / 60], ["Halo Infinite", 11 / 6, 1.7], ["Balatro", 3 + 40 / 60, 0.5], ["Balatro", 4.5, 0.5]]);
    expect(e.hours).toBeCloseTo(2.7, 10);
  });

  it("never counts a window twice when one game ran between two stretches of another", () => {
    const pts = [
      ...windows("2026-11-16T19:00", "2026-11-16T20:00", game("Hades II", 70)),
      ...windows("2026-11-16T20:00", "2026-11-16T20:10", game("Balatro", 50)),
      ...windows("2026-11-16T20:10", "2026-11-16T21:00", game("Hades II", 70)),
    ];
    expect(weekEvenings(pts, ctx()).days[5].sessions.map((s) => [s.game, s.start])).toEqual([["Hades II", 1], ["Balatro", 2], ["Hades II", 2 + 1 / 6]]);
    expect(weekEvenings(pts, ctx()).hours).toBeCloseTo(2, 10);
    expect(gameLibrary(pts, ctx()).hours).toBeCloseTo(2, 10);
  });

  // Two sittings of 1.2 h under a total of 2.3 h.
  it("adds up as it reads: every block, day, game and week from the same rounded sittings", () => {
    const pts = [...windows("2026-11-16T13:00", "2026-11-16T14:10", game("Hades II", 70)), ...windows("2026-11-16T19:00", "2026-11-16T20:10", game("Hades II", 70)), ...windows("2026-11-16T21:00", "2026-11-16T21:10", game("Balatro", 50))];
    const e = weekEvenings(pts, ctx(), 6);
    expect(e.days[5].sessions.map((s) => s.hours)).toEqual([1.2, 1.2, 1 / 6]);
    expect(e.hours).toBeCloseTo(2.4 + 1 / 6, 10);
    expect(gameLibrary(pts, ctx()).games.map((g) => g.hours)).toEqual([2.4, 1 / 6]);
  });

  it("gives one figure for hours played this week to Home, the Games page and Logs", () => {
    const pts = [
      ...week,
      // Before the week began at 6 AM on Wednesday: last week's, on every page.
      ...windows("2026-11-10T21:00", "2026-11-10T23:00", game("Balatro", 50)), ...windows("2026-11-11T01:00", "2026-11-11T03:00", game("Balatro", 50)),
      // An afternoon, a break, two games back to back, and heavy work with no game that ran hot.
      ...windows("2026-11-15T14:00", "2026-11-15T15:00", game("Balatro", 50)), ...windows("2026-11-15T15:30", "2026-11-15T16:30", game("Balatro", 50)),
      ...windows("2026-11-15T16:30", "2026-11-15T17:10", game("Counter-Strike 2", 72)), ...windows("2026-11-14T10:00", "2026-11-14T11:00", { busy: true, cpu: 95, gpu: 40 }),
    ].sort((a, b) => a.t - b.t).filter((p, i, all) => all[i + 1]?.t !== p.t);
    const c = ctx();
    const games = gameLibrary(playWeek(pts, c), c), days = weekEvenings(pts, c, 6);
    expect(games.hours).toBeCloseTo(3 + 2 + 4.5 + 1.5 + 2 + 2 / 3, 10);
    expect(days.hours).toBeCloseTo(games.hours, 10);
    expect(weekStory({ points: pts }, c).figures.played.now).toBeCloseTo(games.hours, 10);
    // Game by game too.
    const byGame = playOf(days.days.flatMap((d) => d.sessions));
    for (const g of games.games) expect(byGame.find((x) => x.name === g.name)!.hours).toBeCloseTo(g.hours, 10);
  });

  it("doesn't call a session hot for a processor built to run at its limit, working as built", () => {
    const pts = windows("2026-11-16T19:00", "2026-11-16T21:00", { ...game("Cyberpunk 2077", 70, 94), cpuLoad: 85 });
    const kinds = (c: InsightContext) => weekEvenings(pts, c).days[5].sessions.map((s) => s.kind);
    expect(kinds(ctx({ cpu: "AMD Ryzen 9 7950X 16-Core Processor" }))).toEqual(["played"]);
    // A chip that isn't built to sit at its limit, or one Rig can't name, still ran hot.
    expect(kinds(ctx({ cpu: "AMD Ryzen 7 7800X3D 8-Core Processor" }))).toEqual(["hot"]);
    expect(kinds(ctx())).toEqual(["hot"]);
    expect(insightContext({ kind: "tower", parts: { cpu: { limit: 95, name: "AMD Ryzen 9 7950X" } } }).cpu).toBe("AMD Ryzen 9 7950X");
  });

  it("marks the part of an evening that ran hot, and never joins two games", () => {
    const pts = [
      ...windows("2026-11-16T19:00", "2026-11-16T19:30", game("Cyberpunk 2077", 86)),
      ...windows("2026-11-16T19:50", "2026-11-16T21:00", game("Cyberpunk 2077", 70)),
      ...windows("2026-11-16T21:20", "2026-11-16T22:00", game("Balatro", 50)),
    ];
    expect(weekEvenings(pts, ctx()).days[5].sessions.map((s) => [s.start, s.hours, s.game, s.kind])).toEqual([[1, 0.5, "Cyberpunk 2077", "hot"], [11 / 6, 1.2, "Cyberpunk 2077", "played"], [3 + 1 / 3, 2 / 3, "Balatro", "played"]]);
  });

  // LockApp, Windows' lock screen, showed as 7.2 hours of play and counted in the hours played.
  it("leaves the lock screen out: no session, no hours played", () => {
    const locked = windows("2026-11-16T21:00", "2026-11-17T04:12", { busy: true, game: "LockApp", cpuLoad: 3, gpuLoad: 1 });
    const pts = [...windows("2026-11-16T19:00", "2026-11-16T20:00", game("TFT", 60)), ...locked];
    const e = weekEvenings(pts, ctx());
    expect(e.days[5].sessions.map((s) => s.game)).toEqual(["TFT"]);
    expect(e.hours).toBe(1);
    expect(weekEvenings(windows("2026-11-16T21:00", "2026-11-16T22:00", { busy: true, game: "LockApp.exe" }), ctx()).days[5].sessions).toEqual([]);
  });

  // ScreenClippingHost, Windows' screenshot overlay, was recorded as "Played 0.5 h".
  it("leaves out a full-screen window recorded as a game while the graphics card sat idle", () => {
    const pts = [...windows("2026-11-16T19:00", "2026-11-16T20:00", game("TFT", 60)), ...windows("2026-11-16T21:30", "2026-11-16T22:00", { busy: true, game: "ScreenClippingHost", cpuLoad: 6, gpuLoad: 2 })];
    const e = weekEvenings(pts, ctx());
    expect(e.days[5].sessions.map((s) => s.game)).toEqual(["TFT"]);
    expect(e.hours).toBe(1);
  });

  it("keeps a busy stretch behind the lock screen as a background task, not a game", () => {
    const pts = windows("2026-11-16T21:00", "2026-11-16T22:00", { busy: true, game: "LockApp", cpuLoad: 92, gpuLoad: 4 });
    const e = weekEvenings(pts, ctx());
    expect(e.days[5].sessions.map((s) => [s.game, s.kind])).toEqual([[null, "background"]]);
    expect(e.hours).toBe(0);
  });

  it("counts an afternoon session from 6 PM", () => {
    const [s] = weekEvenings(windows("2026-11-16T16:00", "2026-11-16T19:00", game("Hades II", 70)), ctx()).days[5].sessions;
    expect(s).toMatchObject({ start: 0, hours: 1, from: at("2026-11-16T16:00") });
  });

  it("leaves out busy stretches that end before the evening", () => {
    expect(weekEvenings(windows("2026-11-16T13:00", "2026-11-16T15:00", game("Hades II", 70)), ctx()).days[5].sessions).toEqual([]);
  });

  it("counts the whole day from 6 AM when asked, a late night still with the day it started in", () => {
    const pts = [...windows("2026-11-16T13:00", "2026-11-16T15:00", game("Hades II", 70)), ...windows("2026-11-16T23:00", "2026-11-17T01:00", game("TFT", 60))];
    const e = weekEvenings(pts, ctx(), 6);
    expect(e.opens).toBe(6);
    expect(e.days[5].sessions.map((s) => [s.game, s.start, s.hours])).toEqual([["Hades II", 7, 2], ["TFT", 17, 2]]);
    expect(e.hours).toBe(4);
    expect(weekEvenings(pts, ctx()).hours).toBe(2);
  });

  it("marks a laptop session hot when the processor nears its limit", () => {
    const pts = windows("2026-11-16T19:00", "2026-11-16T20:00", { busy: true, cpu: 91, gpu: null });
    const [s] = weekEvenings(pts, ctx({ kind: "laptop" })).days[5].sessions;
    expect(s.kind).toBe("hot");
  });

  it("is empty for a PC with no history", () => {
    const e = weekEvenings([], ctx());
    expect(e.days.every((d) => d.sessions.length === 0)).toBe(true);
    expect(e.hours).toBe(0);
  });
});

describe("fanTrend", () => {
  it("gives the fastest fan per local six-hour slice against the fastest slice shown", () => {
    const pts = [
      ...windows("2026-11-16T22:00", "2026-11-16T23:00", { fan: 3000 }),
      ...windows("2026-11-17T03:00", "2026-11-17T04:00", { fan: 900 }),
      ...windows("2026-11-17T13:00", "2026-11-17T14:00", { fan: 1200 }),
      ...windows("2026-11-17T14:00", "2026-11-17T15:00", { fan: 1500 }),
      ...windows("2026-11-17T19:00", "2026-11-17T20:00", { fan: 2400 }),
    ];
    const f = fanTrend(pts, ctx(), 4);
    expect(f.scale).toBe(2400);
    expect(f.columns).toEqual([
      { from: at("2026-11-17T00:00"), rpm: 900, level: 0.375 },
      { from: at("2026-11-17T06:00"), rpm: null, level: null },
      { from: at("2026-11-17T12:00"), rpm: 1500, level: 0.625 },
      { from: at("2026-11-17T18:00"), rpm: 2400, level: 1 },
    ]);
  });

  it("covers the last four days by default and has no speeds without fan readings", () => {
    const f = fanTrend(week.map(({ fan: _fan, ...p }) => p), ctx());
    expect(f.columns).toHaveLength(16);
    expect(f.columns[0].from).toBe(at("2026-11-14T00:00"));
    expect(f.columns.every((c) => c.rpm === null && c.level === null)).toBe(true);
    expect(f.scale).toBeNull();
  });
});

describe("insightContext", () => {
  it("reads the PC's kind and safe limits", () => {
    const c = insightContext({ kind: "laptop", parts: { cpu: { limit: 89 } } }, 0, ny);
    expect(c).toMatchObject({ kind: "laptop", now: 0, limits: { cpu: 89, gpu: 88 } });
  });
});
