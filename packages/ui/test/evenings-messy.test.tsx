// A real week's evenings, as one PC recorded them: a game in short stretches, the lock screen left up overnight, a few
// minutes of an update. The card used to show "ST" and "S" pills, an unnamed sliver, and LockApp as 7.2 h of play.
import { cleanup, render, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { fixedOffset, weekEvenings, type HistoryPoint, type InsightContext } from "@rig/core";
import { WeekCard } from "../src/pages/overview/WeekCard";

const at = (local: string) => Date.parse(`${local}:00Z`);
const ctx: InsightContext = { now: at("2026-12-10T18:30"), offset: fixedOffset(0), kind: "tower", limits: { cpu: 95, gpu: 88 } };

/** Ten-minute history windows from one time up to (not including) another. */
function windows(from: string, to: string, p: Partial<HistoryPoint>): HistoryPoint[] {
  const out: HistoryPoint[] = [];
  for (let t = at(from); t < at(to); t += 10 * 60_000) out.push({ t, cpu: 50, gpu: 50, busy: true, cpuLoad: 40, gpuLoad: 40, ...p });
  return out;
}
const play = (game: string, gpu = 60) => ({ game, gpu });
const slay = play("Slay the Spire 2");

const points = [
  // Friday: TFT twice with an update between.
  ...windows("2026-12-04T18:30", "2026-12-04T19:40", play("TFT")),
  ...windows("2026-12-04T20:00", "2026-12-04T20:40", { game: null, cpuLoad: 85 }),
  ...windows("2026-12-04T21:00", "2026-12-04T22:20", play("TFT")),
  // Saturday: two short stretches 40 minutes apart, two sittings.
  ...windows("2026-12-05T18:00", "2026-12-05T18:30", slay),
  ...windows("2026-12-05T19:10", "2026-12-05T19:40", slay),
  // Sunday: a game, then the lock screen left up all night.
  ...windows("2026-12-06T19:10", "2026-12-06T20:20", slay),
  ...windows("2026-12-06T22:50", "2026-12-07T06:00", { game: "LockApp", cpuLoad: 2, gpuLoad: 1 }),
  // Monday: three stretches with breaks of half an hour and twenty minutes, one sitting.
  ...windows("2026-12-07T19:10", "2026-12-07T19:50", slay),
  ...windows("2026-12-07T20:20", "2026-12-07T21:40", slay),
  ...windows("2026-12-07T22:00", "2026-12-07T22:10", slay),
  // Tuesday: ten minutes of an update.
  ...windows("2026-12-08T20:00", "2026-12-08T20:10", { game: null, cpuLoad: 90 }),
  // Wednesday: Cyberpunk, hot.
  ...windows("2026-12-09T19:00", "2026-12-09T23:00", play("Cyberpunk 2077", 86)),
];

const card = (style?: "pills" | "thin") => render(<WeekCard week={weekEvenings(points, ctx)} recorded name="Atlas" style={style} />).container;
const rows = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>(".pl-tl-row")];
const heard = (row: HTMLElement) => [...row.querySelectorAll(".sr-only")].map((s) => s.textContent);

describe("Evenings with a real week's data", () => {
  afterEach(cleanup);

  it("leaves the lock screen out of the chart, the key and the hours played", () => {
    const c = card();
    expect(c.textContent).not.toMatch(/LockApp/);
    // 2.5 h of TFT, 1 + 1.2 + 3 h of Slay the Spire 2, 4 h of Cyberpunk.
    expect(within(c).getByText("Played").parentElement!.textContent).toBe("11.7 hPlayed");
    expect(heard(rows(c)[2])).toEqual(["Slay the Spire 2, 1.2 h"]);
  });

  it("shows a game's sessions with short breaks as one bar, and a longer break as two", () => {
    const c = card();
    expect(heard(rows(c)[3])).toEqual(["Slay the Spire 2, 3 h"]);
    expect(heard(rows(c)[1])).toEqual(["Slay the Spire 2, 30 min", "Slay the Spire 2, 30 min"]);
  });

  it("names each game in full in a key under the chart, with its hours, most played first", () => {
    const key = within(card()).getByRole("list", { name: "Games" });
    expect(within(key).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Slay the Spire 2 5.2 h", "Cyberpunk 2077 4 h", "TFT 2.5 h", "Background tasks 0.7 h"]);
  });

  it("writes no name cut short: a pill or bar shows a game's whole name or none", () => {
    for (const style of ["pills", "thin"] as const) {
      const c = card(style);
      const names = [...c.querySelectorAll(".pl-tl-what")].map((n) => n.textContent);
      expect(names.length).toBeGreaterThan(0);
      for (const n of names) expect(["Slay the Spire 2", "Cyberpunk 2077", "TFT"]).toContain(n);
      expect(c.querySelector(".pl-tl-abbr")).toBeNull();
      cleanup();
    }
  });

  it("gives each game one hue on its sessions and in the key, and a different one from every other game", () => {
    const c = card();
    const hue = (el: Element) => [...el.classList].find((k) => k.startsWith("game-"));
    const byGame = new Map<string, Set<string | undefined>>();
    for (const p of c.querySelectorAll(".pl-tl-pill:not(.background)")) {
      const game = p.querySelector(".pl-tl-what")!.textContent!;
      byGame.set(game, (byGame.get(game) ?? new Set()).add(hue(p)));
    }
    expect([...byGame.values()].map((s) => s.size)).toEqual([1, 1, 1]);
    const hues = [...byGame.values()].map((s) => [...s][0]);
    expect(new Set(hues).size).toBe(3);
    for (const li of within(c).getByRole("list", { name: "Games" }).querySelectorAll("li:not(.background)")) {
      const game = li.querySelector("span")!.textContent!;
      expect(hue(li.querySelector("i")!)).toBe([...byGame.get(game)!][0]);
    }
  });

  it("draws a long background task as a quiet unnamed line, and leaves off a few minutes of one", () => {
    const c = card();
    const update = rows(c)[0].querySelector(".pl-tl-pill.background")!;
    expect(update.querySelector(".pl-tl-what")).toBeNull();
    expect(update.textContent).toBe("Background task, 40 min");
    expect(within(rows(c)[4]).getByText("Nothing ran")).toBeTruthy();
  });

  // On a phone the line over Saturday read "Slay the Spire 2 for 0.5 h, Slay the Spire 2 for…".
  it("writes each game once on a phone's line over an evening, with its hours that evening", () => {
    const lines = rows(card()).map((r) => r.querySelector(".pl-tl-line")?.textContent ?? null);
    expect(lines).toEqual(["TFT for 2.5 h", "Slay the Spire 2 for 1 h", "Slay the Spire 2 for 1.2 h", "Slay the Spire 2 for 3 h", null, "Cyberpunk 2077 for 4 h, ran hot", null]);
  });

  it("keeps the ran hot mark on the evening that ran hot", () => {
    const wed = rows(card())[5];
    expect(heard(wed)).toEqual(["Cyberpunk 2077, ran hot, 4 h"]);
    expect(wed.querySelector(".pl-tl-pill.hot .pl-tl-dot")).not.toBeNull();
    expect(wed.querySelector(".pl-tl-pill.hot b")!.textContent).toBe("4 h ran hot");
  });
});
