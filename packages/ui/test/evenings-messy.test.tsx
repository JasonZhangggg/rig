// A real week's evenings, as one PC recorded them: a game in short stretches, the lock screen left up overnight, a few
// minutes of an update. The card used to show "ST" and "S" pills, an unnamed sliver, and LockApp as 7.2 h of play.
// Now each evening is one bar of its hours and a line of words.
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

const card = () => render(<WeekCard week={weekEvenings(points, ctx)} recorded name="Atlas" />).container;
const rows = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>(".ev-row")];
const heard = (row: HTMLElement) => [...row.querySelectorAll(".ev-part .sr-only")].map((s) => s.textContent);
/** An evening's words at the end of its bar, as they read, or null where it has none. */
const words = (row: HTMLElement) => {
  const said = row.querySelector(".ev-said");
  return said ? [...said.children].map((c) => c.textContent).join(" ") : null;
};

describe("Evenings with a real week's data", () => {
  afterEach(cleanup);

  it("leaves the lock screen out of the chart, the key and the hours played", () => {
    const c = card();
    expect(c.textContent).not.toMatch(/LockApp/);
    // 2.5 h of TFT, 1 + 1.2 + 3 h of Slay the Spire 2, 4 h of Cyberpunk.
    expect(within(c).getByText("Played").parentElement!.textContent).toBe("11.7 hPlayed");
    expect(heard(rows(c)[2])).toEqual(["Slay the Spire 2, 1.2 h"]);
  });

  it("adds up a game's sittings in an evening, so the bar and its words give the evening's hours of it", () => {
    const c = card();
    expect(heard(rows(c)[1])).toEqual(["Slay the Spire 2, 1 h"]);
    expect(heard(rows(c)[3])).toEqual(["Slay the Spire 2, 3 h"]);
    expect(heard(rows(c)[0])).toEqual(["TFT, 2.5 h", "Background tasks, 40 min"]);
  });

  it("names every evening in words at its bar's end, whole", () => {
    expect(rows(card()).map(words)).toEqual(["2.5 h TFT", "1 h Slay the Spire 2", "1.2 h Slay the Spire 2", "3 h Slay the Spire 2", null, "4 h Cyberpunk 2077 ran hot", null]);
  });

  it("names each game in full in a line under the chart, with its week's hours, most played first", () => {
    const key = within(card()).getByRole("list", { name: "Games" });
    expect(within(key).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Slay the Spire 2 5.2 h", "Cyberpunk 2077 4 h", "TFT 2.5 h", "Background tasks 40 min"]);
  });

  // Every grey game had the same grey swatch in the key, which told them apart from nothing.
  it("gives a swatch in that line only to the blue game and the faint background tasks", () => {
    const key = within(card()).getByRole("list", { name: "Games" });
    const swatched = within(key).getAllByRole("listitem").filter((li) => li.querySelector("i")).map((li) => li.querySelector("span")!.textContent);
    expect(swatched).toEqual(["Slay the Spire 2", "Background tasks"]);
  });

  it("draws the week's most played game as the chart's highlight on its bars and in the key, and no other game", () => {
    const c = card();
    const top = [...c.querySelectorAll(".ev-part.top")].map((p) => p.textContent);
    expect(top).toEqual(["Slay the Spire 2, 1 h", "Slay the Spire 2, 1.2 h", "Slay the Spire 2, 3 h"]);
    const key = within(c).getByRole("list", { name: "Games" });
    expect([...key.querySelectorAll("li.top")].map((li) => li.querySelector("span")!.textContent)).toEqual(["Slay the Spire 2"]);
  });

  it("draws a long background task as a quiet tail after the games, unnamed, and leaves off a few minutes of one", () => {
    const fri = rows(card())[0];
    const tail = fri.querySelector(".ev-part.background")!;
    expect(tail.previousElementSibling!.className).toBe("ev-bar");
    expect(words(fri)).toBe("2.5 h TFT");
    expect(within(rows(card())[4]).getByText("Nothing ran")).toBeTruthy();
  });

  it("keeps the ran hot mark on the evening that ran hot", () => {
    const wed = rows(card())[5];
    expect(heard(wed)).toEqual(["Cyberpunk 2077, ran hot, 4 h"]);
    expect(wed.querySelector(".ev-part.hot")).not.toBeNull();
    expect(within(wed).getByText("ran hot").querySelector(".warm-mark")).not.toBeNull();
  });
});
