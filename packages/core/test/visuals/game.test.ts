import { describe, expect, it } from "vitest";
import { buildVisual, VISUAL_FIELDS, VISUAL_POINTS, visualText, type LinesVisual, type VisualData, type VisualInput } from "../../src";
import { at, dayLog, MIN, NOW, pcData, windows } from "./pc";

const league = (gpu: number, cpu = 60) => ({ busy: true, game: "League of Legends", gpu, cpu });
/** Monday's League peaks at 76, Tuesday's at 79 an hour in, with Counter-Strike after it. */
const month = [
  ...windows("2026-11-16T10:00", "2026-11-16T19:00"),
  ...windows("2026-11-16T19:00", "2026-11-16T21:00", (i) => league(i === 6 ? 76 : 68)),
  ...windows("2026-11-17T09:00", "2026-11-17T17:00"),
  ...windows("2026-11-17T17:00", "2026-11-17T19:00", (i) => league(i === 6 ? 79 : 70)),
  ...windows("2026-11-17T19:30", "2026-11-17T20:30", { busy: true, game: "Counter-Strike 2", gpu: 82, cpu: 70 }),
];

async function shown(input: VisualInput, d: VisualData) {
  const built = await buildVisual(input, d);
  if ("none" in built) throw new Error(built.none);
  return { v: built.visual as LinesVisual, says: built.says };
}
const why = async (input: VisualInput, d: VisualData) => { const b = await buildVisual(input, d); return "none" in b ? [b.none, b.hint].join("\n") : "drew something"; };

describe("a game's readings", () => {
  it("draws the last time League was played, with the graphics card leading, its highest and its limit", async () => {
    const { v, says } = await shown({ what: "game_session", game: "league" }, await pcData({ points: month }));
    expect(v.title).toBe("League of Legends");
    expect(v.span).toEqual({ from: at("2026-11-17T17:00"), to: at("2026-11-17T19:00") });
    expect(v.lines).toEqual([{ name: "Processor", high: 60, usual: 60 }, { name: "Graphics card", lead: true, high: 79, usual: 70 }]);
    expect(v.peak).toEqual({ t: at("2026-11-17T18:00"), v: 79 });
    expect(v.limit).toEqual({ v: 90 });
    expect(v.points).toHaveLength(12);
    expect(says).toContain("Graphics card: highest 79°C (Tue, Nov 17, 6:00 PM), 70°C most of the time");
    expect(says).toContain("Other sittings Rig kept: 7:00 to 9:00 PM yesterday (highest 76°C, mostly 68°C).");
  });

  it.each([["lol", "League of Legends"], ["LEAGUE OF LEGENDS", "League of Legends"], ["cs2", "Counter-Strike 2"], ["counter strike", "Counter-Strike 2"]])("finds the game the person means by %s", async (game, title) => {
    expect((await shown({ what: "game_session", game }, await pcData({ points: month }))).v.title).toBe(title);
  });

  it("draws an earlier sitting when asked about that day", async () => {
    const { v } = await shown({ what: "game_session", game: "league", at: "2026-11-16T12:00:00Z" }, await pcData({ points: month }));
    expect(v.peak).toEqual({ t: at("2026-11-16T20:00"), v: 76 });
  });

  it("lays two sittings over each other from their own starts", async () => {
    const { v } = await shown({ what: "game_session", game: "league", against: "earlier" }, await pcData({ points: month }));
    expect(v.elapsed).toBe(true);
    expect(v.lines.map((l) => [l.name, l.high, l.lead])).toEqual([["Earlier", 76, undefined], ["This time", 79, true]]);
    expect(v.spans?.map((s) => s.from)).toEqual([at("2026-11-16T19:00"), at("2026-11-17T17:00")]);
    expect(v.points[6]).toEqual([60 * MIN, 76, 79]);
  });

  it("takes the day log's closer readings and keeps each ten minutes' highest on them", async () => {
    const log = dayLog("2026-11-17T17:00", "2026-11-17T19:00", 2 * MIN, () => ({ gpu: 69, cpu: 58 }));
    const { v } = await shown({ what: "game_session", game: "league" }, await pcData({ points: month, logs: [log] }));
    expect(v.points.length).toBeGreaterThan(50);
    expect(v.peak?.v).toBe(79);
    expect(Math.min(...v.points.map((p) => p[2]!))).toBe(69);
  });

  it("keeps the highest reading when a long sitting is thinned", async () => {
    const log = dayLog("2026-11-17T09:00", "2026-11-17T17:00", 30_000, (_t, i) => ({ gpu: i === 501 ? 84 : 65 }));
    const long = windows("2026-11-17T09:00", "2026-11-17T17:00", league(65));
    const { v } = await shown({ what: "game_session", game: "league" }, await pcData({ points: long, logs: [log] }));
    expect(v.points.length).toBeLessThanOrEqual(VISUAL_POINTS);
    expect(Math.max(...v.points.map((p) => p[2]!))).toBe(84);
  });

  it("says the recorder wasn't on for a game it never saw, and which ones it did", async () => {
    const said = await why({ what: "game_session", game: "valorant" }, await pcData({ points: month }));
    expect(said).toContain("Rig didn't see valorant running in the last 30 days. It only has readings from 2 of those days");
    expect(said).toContain("Counter-Strike 2");
  });

  it("says there are no readings at all on a PC Rig only just met", async () => {
    expect(await why({ what: "game_session", game: "league" }, await pcData())).toMatch(/no readings kept for this PC yet/);
  });

  it("says there's nothing to compare after one sitting", async () => {
    expect(await why({ what: "game_session", game: "cs2", against: "earlier" }, await pcData({ points: month }))).toMatch(/no other time you played Counter-Strike 2/);
  });
});

describe("figures that stay true however closely a stretch was logged", () => {
  /** Nine to midnight at 80, logged every four minutes as a finished day is, then two hours at 62, logged every 30 seconds. */
  const late = [...windows("2026-11-16T21:00", "2026-11-17T00:00", league(80)), ...windows("2026-11-17T00:00", "2026-11-17T02:00", league(62))];
  const logs = [dayLog("2026-11-16T21:00", "2026-11-16T23:56", 4 * MIN, () => ({ gpu: 80 })), dayLog("2026-11-17T00:00", "2026-11-17T02:00", MIN / 2, () => ({ gpu: 62 }))];

  it("draws a night past midnight in one piece, and says what most of the whole of it was", async () => {
    const { v } = await shown({ what: "game_session", game: "league" }, await pcData({ points: late, logs }));
    expect(v.lines.at(-1)).toMatchObject({ high: 80, usual: 80 });
    const gaps = v.points.slice(1).map((p, i) => p[0] - v.points[i][0]);
    expect(Math.max(...gaps)).toBeLessThan(3 * ((v.points.at(-1)![0] - v.points[0][0]) / v.points.length));
  });

  it("measures a sitting with a log and one without alike", async () => {
    const same = (i: number) => league(i % 2 ? 80 : 78), points = [...windows("2026-11-08T19:00", "2026-11-08T21:00", same), ...windows("2026-11-17T17:00", "2026-11-17T19:00", same)];
    const { v } = await shown({ what: "game_session", game: "league", against: "earlier" }, await pcData({ points, logs: [dayLog("2026-11-17T17:00", "2026-11-17T19:00", MIN, () => ({ gpu: 70 }))] }));
    expect(v.lines[0].usual).toBe(v.lines[1].usual);
  });

  it("leaves out a peak from before the stretch", async () => {
    const points = [...windows("2026-11-17T15:00", "2026-11-17T15:10", { gpu: 85 }), ...windows("2026-11-17T15:10", "2026-11-17T17:00", { gpu: 60 })];
    const { v } = await shown({ what: "readings", from: "2026-11-17T15:05:00Z", to: "2026-11-17T17:00:00Z" }, await pcData({ points, logs: [dayLog("2026-11-17T15:00", "2026-11-17T17:00", 2 * MIN, () => ({ gpu: 58 }))] }));
    expect(v.peak?.v).toBe(60);
  });

  it("says a game only just started has too little to draw, with what there is", async () => {
    expect(await why({ what: "game_session", game: "league" }, await pcData({ points: windows("2026-11-17T20:50", "2026-11-17T21:00", league(70)) }))).toMatch(/only just started League of Legends.*at 70°C at most/);
  });
});

describe("finding the game meant", () => {
  const both = [...windows("2026-11-16T19:00", "2026-11-16T21:00", { busy: true, game: "原神", gpu: 66, cpu: 50 }), ...windows("2026-11-17T17:00", "2026-11-17T19:00", { busy: true, game: "Hades", gpu: 60, cpu: 50 })];
  it("knows a name in any script, and never takes it for another", async () => {
    const d = await pcData({ points: both });
    expect((await shown({ what: "game_session", game: "原神" }, d)).v.title).toBe("原神");
    expect(await why({ what: "game_session", game: "valorant" }, d)).toMatch(/didn't see valorant/);
    expect(await why({ what: "game_session", game: "hades 2" }, d)).toMatch(/didn't see hades 2[^]*Hades, last played/);
  });
});

describe("readings over a stretch", () => {
  it("won't draw another day for a time it can't read", async () => {
    for (const from of ["2026-11-10", "2026-11-10T00:00:00", "last Tuesday"]) expect(await why({ what: "readings", from }, await pcData({ points: month }))).toMatch(/couldn't tell which time was meant/);
  });

  it("marks a blue screen over the app crashes that came after it", async () => {
    const e = (iso: string, over: object) => ({ t: at(iso), kind: "crash", level: "error", message: "", ...over });
    const events = [...["18:50", "18:30", "18:10"].map((t) => e(`2026-11-17T${t}`, { id: 1000, source: "Application Error", log: "Application", message: "Faulting application name: Discord.exe, version: 1" })), e("2026-11-17T17:20", { id: 1001, source: "Microsoft-Windows-WER-SystemErrorReporting", log: "System" })] as unknown as VisualData["events"];
    const { v } = await shown({ what: "readings", from: "2026-11-17T17:00:00Z", to: "2026-11-17T19:00:00Z" }, await pcData({ points: month, events }));
    expect(v.marks?.[0].label).toBe("Windows crashed (blue screen)");
    expect(v.note).toBe("1 more problem was logged in this time.");
  });

  it("marks a crash on the line and says when nothing was recorded", async () => {
    const points = [...windows("2026-11-17T12:00", "2026-11-17T14:00", { gpu: 60 }), ...windows("2026-11-17T16:00", "2026-11-17T18:00", { gpu: 66 })];
    const events = [{ t: at("2026-11-17T17:00"), kind: "crash", id: 1001, source: "BugCheck", log: "System", level: "critical", message: "The computer has rebooted from a bugcheck." }] as unknown as VisualData["events"];
    const { v, says } = await shown({ what: "readings", from: "2026-11-17T12:00:00Z", to: "2026-11-17T18:00:00Z" }, await pcData({ points, events }));
    expect(v.marks).toHaveLength(1);
    expect(v.marks![0].t).toBe(at("2026-11-17T17:00"));
    expect(v.gaps).toEqual([{ from: at("2026-11-17T13:50"), to: at("2026-11-17T16:00") }]);
    expect(says).toContain("Nothing was recorded");
  });

  it("says why there's nothing when the PC was off", async () => {
    expect(await why({ what: "readings", from: "2026-11-15T00:00:00Z", to: "2026-11-15T06:00:00Z" }, await pcData({ points: month }))).toMatch(/neither Rig nor its background recorder was running then, or the PC was off/);
  });

  it("draws the two hours before a crash by its ref", async () => {
    const events = [{ t: at("2026-11-17T18:30"), kind: "crash", id: 1001, source: "Microsoft-Windows-WER-SystemErrorReporting", log: "System", level: "error", message: "The computer has rebooted from a bugcheck." }] as unknown as VisualData["events"];
    const { v } = await shown({ what: "readings", incident: "i1" }, await pcData({ points: month, events }));
    expect(v.span).toEqual({ from: at("2026-11-17T16:30"), to: at("2026-11-17T18:40") });
    expect(v.marks?.[0].t).toBe(at("2026-11-17T18:30"));
    expect(await why({ what: "readings", incident: "i1" }, await pcData({ points: month }))).toMatch(/no crashes, graphics resets or sudden shutdowns/);
  });

  it("draws one part alone when asked", async () => {
    const { v } = await shown({ what: "readings", part: "cpu" }, await pcData({ points: month }));
    expect(v.lines.map((l) => l.name)).toEqual(["Processor"]);
  });
});

describe("what Claude can ask for", () => {
  it("has no field that could hold a figure, a title or a caption", () => {
    expect(Object.entries(VISUAL_FIELDS).filter(([, f]) => f.type !== "string").map(([k]) => k)).toEqual(["page"]);
  });

  it("ignores figures slipped into a call", async () => {
    const d = await pcData({ points: month }), plain = await shown({ what: "game_session", game: "league" }, d);
    const { v } = await shown({ what: "game_session", game: "league", peak: 99, title: "On fire", points: [[NOW, 99, 99]] } as VisualInput, d);
    expect(v).toEqual(plain.v);
  });

  it("names the kinds when asked for one it doesn't have", async () => {
    expect(await why({ what: "pie_chart" }, await pcData())).toMatch(/what must be one of: game_session/);
  });

  it("gives the same figures in words in the person's unit", async () => {
    const { v } = await shown({ what: "game_session", game: "league" }, await pcData({ points: month }));
    expect(visualText(v, { timeZone: "UTC", now: NOW, unit: "f" })).toContain("Graphics card: highest 174°F");
  });
});
