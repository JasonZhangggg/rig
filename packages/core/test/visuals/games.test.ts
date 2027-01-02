import { describe, expect, it } from "vitest";
import { buildVisual, type BarsVisual, type VisualData, type VisualInput } from "../../src";
import { at, NOW, pcData, windows } from "./pc";

async function shown(input: VisualInput, d: VisualData) {
  const built = await buildVisual(input, d);
  if ("none" in built) throw new Error(built.none);
  return { v: built.visual as BarsVisual, says: built.says };
}
const why = async (input: VisualInput, d: VisualData) => { const b = await buildVisual(input, d); return "none" in b ? b.none : "drew something"; };
const play = (game: string, gpu: number | null, peak = gpu) => (i: number) => ({ busy: true, game, gpu: i === 1 ? peak : gpu, cpu: 60 });

const month = [
  ...windows("2026-11-14T10:00", "2026-11-14T15:00", play("Counter-Strike 2", 66, 70)),
  ...windows("2026-11-15T10:00", "2026-11-15T12:00", play("Cyberpunk 2077", 80, 86)),
  ...windows("2026-11-16T10:00", "2026-11-16T11:30", play("League of Legends", 60, 64)),
];

describe("games side by side", () => {
  it("puts the hottest first, each against the card's limit, with what it mostly was", async () => {
    const { v } = await shown({ what: "games", of: "heat" }, await pcData({ points: month }));
    expect(v.title).toBe("Graphics card, hottest by game");
    expect(v.rows).toEqual([
      { name: "Cyberpunk 2077", v: 86, of: 90, usual: 80, look: true, says: "near the limit", lead: true },
      { name: "Counter-Strike 2", v: 70, of: 90, usual: 66 },
      { name: "League of Legends", v: 64, of: 90, usual: 60 },
    ]);
    expect(v.span).toEqual({ from: at("2026-11-14T10:00"), to: NOW });
  });

  it("marks one that reached the limit, and only on the card's own limit", async () => {
    const points = windows("2026-11-15T10:00", "2026-11-15T12:00", play("Cyberpunk 2077", 88, 91)), d = await pcData({ points });
    expect((await shown({ what: "games", of: "heat" }, d)).v.rows[0].look).toBe(true);
    const gpu = { ...d.view.parts!.gpu, limitGuess: true };
    const [row] = (await shown({ what: "games", of: "heat" }, { ...d, view: { ...d.view, parts: { ...d.view.parts, gpu } } })).v.rows;
    expect(row).toMatchObject({ guess: true });
    expect(row.look).toBeUndefined();
  });

  it("puts the most played first when asked what's played most", async () => {
    const { v, says } = await shown({ what: "games" }, await pcData({ points: month }));
    expect(v.unit).toBe("hours");
    expect(v.rows).toEqual([{ name: "Counter-Strike 2", v: 5, lead: true }, { name: "Cyberpunk 2077", v: 2 }, { name: "League of Legends", v: 1.5 }]);
    expect(says).toContain("Every game together: 8.5 hours.");
  });

  it("shows eight, and says how many more there are", async () => {
    const points = Array.from({ length: 10 }, (_, k) => windows(`2026-11-${String(k + 2).padStart(2, "0")}T10:00`, `2026-11-${String(k + 2).padStart(2, "0")}T1${Math.min(9, k + 1)}:00`, play(`Game ${k}`, 60))).flat();
    const { v } = await shown({ what: "games" }, await pcData({ points }));
    expect(v.rows).toHaveLength(8);
    expect(v.note).toBe("2 more games played less.");
  });

  it("counts only from the day asked about", async () => {
    const d = await pcData({ points: month });
    expect((await shown({ what: "games", from: "2026-11-16T00:00:00Z" }, d)).v.rows.map((r) => r.name)).toEqual(["League of Legends"]);
    expect(await why({ what: "games", from: "2026-11-17T00:00:00Z" }, d)).toBe("Rig has no readings since Tue, Nov 17.");
  });

  it("says why there's none", async () => {
    expect(await why({ what: "games" }, await pcData())).toMatch(/no readings kept for this PC yet/);
    expect(await why({ what: "games" }, await pcData({ points: windows("2026-11-16T10:00", "2026-11-16T12:00") }))).toMatch(/didn't see a game running in the last 30 days/);
    const d = await pcData({ points: month.map((p) => ({ ...p, gpu: null, cpu: null })) });
    expect(await why({ what: "games", of: "heat" }, d)).toMatch(/has no temperatures from them/);
  });
});
