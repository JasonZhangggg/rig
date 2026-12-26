// A real week's evenings, as one PC recorded them: a game in short stretches, the lock screen left up overnight, a few
// minutes of an update. The card used to show "ST" and "S" pills, an unnamed sliver, and LockApp as 7.2 h of play.
// Now each sitting is a block on the evening's clock, named in full where the name fits.
import { cleanup, render, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { fixedOffset, gameLibrary, playWeek, weekEvenings, type HistoryPoint, type InsightContext } from "@rig/core";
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
  // Monday: three stretches with breaks of half an hour and twenty minutes, three blocks.
  ...windows("2026-12-07T19:10", "2026-12-07T19:50", slay),
  ...windows("2026-12-07T20:20", "2026-12-07T21:40", slay),
  ...windows("2026-12-07T22:00", "2026-12-07T22:10", slay),
  // Tuesday: an afternoon of Hades II, then ten minutes of an update.
  ...windows("2026-12-08T14:00", "2026-12-08T15:30", play("Hades II")),
  ...windows("2026-12-08T20:00", "2026-12-08T20:10", { game: null, cpuLoad: 90 }),
  // Wednesday: Cyberpunk, hot.
  ...windows("2026-12-09T19:00", "2026-12-09T23:00", play("Cyberpunk 2077", 86)),
];

const card = () => render(<WeekCard week={weekEvenings(points, ctx)} recorded name="Atlas" />).container;
const days = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>(".ev-day")];
/** What ran each sitting of an evening, read out: the start of each block's sentence, before its clock. */
const heard = (day: HTMLElement) => [...day.querySelectorAll(".ev-s .sr-only")].map((s) => s.textContent!.replace(/\s/g, " "));
/** The names written inside an evening's blocks. */
const named = (day: HTMLElement) => [...day.querySelectorAll(".ev-line.name")].map((l) => l.textContent);
const sum = (day: HTMLElement) => day.querySelector(".ev-sum")!.textContent;

describe("Evenings with a real week's data", () => {
  afterEach(cleanup);

  it("leaves the lock screen out of the chart, the key and the hours played", () => {
    const c = card();
    expect(c.textContent).not.toMatch(/LockApp/);
    // 2.5 h of TFT, 1 + 1.2 + 3 h of Slay the Spire 2, 4 h of Cyberpunk.
    expect(within(c).getByText("Played").parentElement!.textContent).toBe("10.8 hPlayed");
    expect(heard(days(c)[2])).toEqual(["Slay the Spire 2, 7:10 PM to 8:20 PM, 1.2 h"]);
  });

  it("draws each sitting as its own block, when it ran, and adds them up under the evening", () => {
    const c = card();
    expect(heard(days(c)[1])).toEqual(["Slay the Spire 2, 6 PM to 6:30 PM, 30 min", "Slay the Spire 2, 7:10 PM to 7:40 PM, 30 min"]);
    expect(sum(days(c)[1])).toBe("1 h");
    // A break longer than one window splits the block, so what a block says is what it counts for.
    expect(heard(days(c)[3])).toEqual(["Slay the Spire 2, 7:10 PM to 7:50 PM, 40 min", "Slay the Spire 2, 8:20 PM to 9:40 PM, 1.3 h", "Slay the Spire 2, 10 PM to 10:10 PM, 10 min"]);
    expect(heard(days(c)[0])).toEqual(["TFT, 6:30 PM to 7:40 PM, 1.2 h", "Background tasks, 8 PM to 8:40 PM, 40 min", "TFT, 9 PM to 10:20 PM, 1.3 h"]);
    expect(sum(days(c)[0])).toBe("2.5 h");
  });

  // A day of one 2.4 h block said 1.6 h under it: the block counted half an hour of a launcher and an update as the game.
  it("writes hours that add up: the blocks to their day, the days to the card, and the same by game as the key and the Games page", () => {
    const busy = [...points,
      ...windows("2026-12-07T18:20", "2026-12-07T19:10", { game: null, cpuLoad: 90 }),
      ...windows("2026-12-09T23:10", "2026-12-10T00:20", play("Halo Infinite")), ...windows("2026-12-10T00:50", "2026-12-10T01:20", play("Halo Infinite")),
    ].sort((a, b) => a.t - b.t);
    const c = render(<WeekCard week={weekEvenings(busy, ctx, 6)} recorded name="Atlas" />).container;
    const inHours = (text: string) => { const [, n, unit] = /([\d.]+)\s(h|min)\b(?!.*\s(?:h|min)\b)/.exec(text)!; return unit === "h" ? Number(n) : Number(n) / 60; };
    const total = (list: number[]) => list.reduce((a, b) => a + b, 0);
    const games = (day: HTMLElement) => heard(day).filter((s) => !s.startsWith("Background"));
    for (const day of days(c)) {
      const mine = games(day).map(inHours);
      if (mine.length) expect(Math.abs(total(mine) - inHours(sum(day)!))).toBeLessThan(0.051);
      else expect(sum(day)).toBe("–");
    }
    const all = days(c).flatMap(games), big = inHours(within(c).getByText("Played").parentElement!.textContent!.replace("Played", ""));
    expect(Math.abs(total(all.map(inHours)) - big)).toBeLessThan(0.051);
    const key = within(within(c).getByRole("list", { name: "Games" })).getAllByRole("listitem").map((li) => li.textContent!), lib = gameLibrary(playWeek(busy, ctx), ctx);
    for (const g of lib.games.slice(0, 3)) {
      const said = inHours(key.find((k) => k.startsWith(g.name))!);
      expect(Math.abs(said - g.hours)).toBeLessThan(0.051);
      expect(Math.abs(total(all.filter((s) => s.startsWith(g.name)).map(inHours)) - said)).toBeLessThan(0.051);
    }
    expect(big).toBeCloseTo(lib.hours, 1);
  });

  it("names every game whole inside its blocks, never by initials", () => {
    const c = card();
    expect(days(c).map(named)).toEqual([["TFT", "TFT"], ["Slay the Spire 2", "Slay the Spire 2"], ["Slay the Spire 2"], ["Slay the Spire 2", "Slay the Spire 2", "Slay the Spire 2"], [], ["Cyberpunk 2077"], []]);
  });

  it("names each game in full in a line under the chart, with its week's hours, most played first", () => {
    const key = within(card()).getByRole("list", { name: "Games" });
    expect(within(key).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Slay the Spire 2 4.3 h", "Cyberpunk 2077 4 h", "TFT 2.5 h", "Background tasks 40 min"]);
  });

  // Every grey game had the same grey swatch in the key, which told them apart from nothing.
  it("gives a swatch in that line only to the blue game and the faint background tasks", () => {
    const key = within(card()).getByRole("list", { name: "Games" });
    const swatched = within(key).getAllByRole("listitem").filter((li) => li.querySelector("i")).map((li) => li.querySelector("span")!.textContent);
    expect(swatched).toEqual(["Slay the Spire 2", "Background tasks"]);
  });

  it("draws the week's most played game as the chart's highlight on its blocks and in the key, and no other game", () => {
    const c = card();
    const top = [...c.querySelectorAll(".ev-s.top .ev-line.name")].map((p) => p.textContent);
    expect(top).toEqual(Array(6).fill("Slay the Spire 2"));
    expect(c.querySelectorAll(".ev-s.other")).toHaveLength(3);
    const key = within(c).getByRole("list", { name: "Games" });
    expect([...key.querySelectorAll("li.top")].map((li) => li.querySelector("span")!.textContent)).toEqual(["Slay the Spire 2"]);
  });

  it("draws a long background task as a quiet strip, unnamed, and leaves off a few minutes of one", () => {
    const fri = days(card())[0];
    const task = fri.querySelector(".ev-s.background")!;
    expect(task.querySelector(".ev-line")).toBeNull();
    expect(within(days(card())[4]).getByText("Nothing ran")).toBeTruthy();
  });

  it("keeps the ran hot mark on the evening that ran hot", () => {
    const wed = days(card())[5];
    expect(heard(wed)).toEqual(["Cyberpunk 2077, ran hot, 7 PM to 11 PM, 4 h"]);
    expect(wed.querySelector(".ev-s.hot")).not.toBeNull();
    expect(wed.querySelector(".ev-hot")!.textContent).toBe("ran hot");
    expect(wed.querySelector(".ev-hot .warm-mark")).not.toBeNull();
  });
});

// The same week counted from 6 AM: the afternoon's play shows, in either style.
describe("When you played, the whole day of a real week", () => {
  afterEach(cleanup);
  const whole = (style?: "calendar" | "clock") => render(<WeekCard week={weekEvenings(points, ctx, 6)} recorded name="Atlas" style={style} />).container;

  it("leaves an afternoon's play out of the evenings", () => {
    const c = card();
    expect(c.textContent).not.toMatch(/Hades II/);
    expect(heard(days(c)[4])).toEqual([]);
  });

  it("shows an afternoon's play on the calendar, with the clock starting at its hour", () => {
    const c = whole();
    expect(heard(days(c)[4])).toEqual(["Hades II, 2 PM to 3:30 PM, 1.5 h"]);
    expect(within(c).getByText("Played").parentElement!.textContent).toBe("12.3 hPlayed");
    const hours = [...c.querySelectorAll(".ev-hours > li")].map((l) => l.textContent!.replace(/\s/g, " "));
    expect(hours[0]).toBe("2 PM");
    // Every hour says its AM or PM, never a bare number.
    for (const h of hours) expect(h).toMatch(/^\d{1,2} [AP]M$/);
  });

  it("shows an afternoon's play on the clock, on Tuesday's dial", () => {
    const tue = [...whole("clock").querySelectorAll<HTMLElement>(".evd-dial")][4];
    expect([...tue.querySelectorAll(".evd-face > .sr-only")].map((s) => s.textContent!.replace(/\s/g, " "))).toEqual(["Hades II, 2 PM to 3:30 PM, 1.5 h"]);
    expect(tue.querySelector(".evd-mid")!.textContent).toBe("1.5 h");
  });
});
