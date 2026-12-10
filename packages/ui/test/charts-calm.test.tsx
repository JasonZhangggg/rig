// Home's charts, calmer: each says a thing once, and "ran hot" looks the same wherever it shows.
import { cleanup, render, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { fixedOffset, weekEvenings, type DayTemps, type HistoryPoint, type InsightContext, type WeekTemps } from "@rig/core";
import { TempsCard } from "../src/pages/overview/TempsCard";
import { WeekCard } from "../src/pages/overview/WeekCard";

const at = (local: string) => Date.parse(`${local}:00Z`);
const ctx: InsightContext = { now: at("2026-12-10T18:30"), offset: fixedOffset(0), kind: "tower", limits: { cpu: 95, gpu: 88 } };

function windows(from: string, to: string, p: Partial<HistoryPoint>): HistoryPoint[] {
  const out: HistoryPoint[] = [];
  for (let t = at(from); t < at(to); t += 10 * 60_000) out.push({ t, cpu: 50, gpu: 50, busy: true, cpuLoad: 40, gpuLoad: 40, ...p });
  return out;
}

const evenings = [
  ...windows("2026-12-06T19:00", "2026-12-06T21:30", { game: "Counter-Strike 2", gpu: 70 }),
  ...windows("2026-12-09T19:00", "2026-12-09T23:00", { game: "Cyberpunk 2077", gpu: 86 }),
];
const week = (style?: "pills" | "thin") => render(<WeekCard week={weekEvenings(evenings, ctx)} recorded name="Atlas" style={style} />).container;
const rowOf = (c: HTMLElement, game: string) => [...c.querySelectorAll<HTMLElement>(".pl-tl-row")].find((r) => r.textContent!.includes(game))!;

describe("Evenings this week", () => {
  afterEach(cleanup);

  it("says an evening ran hot in words beside its pill, and keeps the pill to the game and its hours", () => {
    const wed = rowOf(week(), "Cyberpunk 2077");
    const pill = wed.querySelector<HTMLElement>(".pl-tl-pill.hot .pl-tl-in")!;
    expect(pill.textContent).toBe("Cyberpunk 2077" + "4 h");
    const words = within(wed).getByText("ran hot");
    expect(pill.contains(words)).toBe(false);
    expect(words.parentElement!.querySelector(".warm-mark")).not.toBeNull();
  });

  it("says it the same way on a thin bar", () => {
    const wed = rowOf(week("thin"), "Cyberpunk 2077");
    const words = within(wed).getByText("ran hot");
    expect(words.parentElement!.querySelector(".warm-mark")).not.toBeNull();
  });

  it("draws no hour lines across the rows, and names the hours on the axis under them", () => {
    const c = week();
    expect(c.querySelectorAll(".pl-tl-lane .pl-tl-hour")).toHaveLength(0);
    expect(within(c.querySelector<HTMLElement>(".pl-tl-axis")!).getByText("6 PM")).toBeTruthy();
  });

  it("keeps the key, so a session too short for its name is still named", () => {
    const key = within(week()).getByRole("list", { name: "Games" });
    expect(within(key).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Cyberpunk 2077 4 h", "Counter-Strike 2 2.5 h"]);
  });
});

const DAY = 86_400_000;
/** A graphics card's week, Wednesday at 90° against a limit of 88°. */
const temps = (peaks = [78, 78, 78, 50, 74, 90, 51]): WeekTemps => ({
  subject: "gpu",
  days: peaks.map((peak, i): DayTemps => ({ day: Date.UTC(2026, 11, 4) + i * DAY, idle: 46, typical: Math.min(peak, 69), peak })),
  peak: Math.max(...peaks),
});
const tempsCard = (style: "rows" | "caps" | "big", peaks?: number[]) =>
  render(<TempsCard temps={temps(peaks)} name="Atlas" style={style} limits={{ gpu: 88 }} />).container;
const warm = (el: Element) => el.querySelectorAll(".warm-mark").length;

describe("Temperatures this week", () => {
  afterEach(cleanup);

  it("lists the days with no row of column names over them", () => {
    const c = tempsCard("rows");
    expect(c.querySelector('[role="img"]')!.textContent).not.toMatch(/Idle|Gaming|Peak/);
  });

  it("marks the day that came near the limit with the warm mark, and no other", () => {
    for (const style of ["rows", "caps", "big"] as const) {
      const days = [...tempsCard(style).querySelectorAll(".pl-fc-row, .pl-cap-col:not(.pl-cap-key), .pl-big-day")];
      expect(days.map(warm)).toEqual([0, 0, 0, 0, 0, 1, 0]);
      cleanup();
    }
  });

  it("marks no day when the hottest stayed well under the limit", () => {
    const c = tempsCard("rows", [70, 72, 71, 50, 74, 76, 51]);
    expect(warm(c)).toBe(0);
  });

  it("writes only each day's peak on the pills, and leaves the other figures to its card", () => {
    const c = tempsCard("caps");
    const figures = [...c.querySelectorAll(".pl-cap-col:not(.pl-cap-key)")].map((d) => d.textContent!.match(/\d+/g));
    expect(figures).toEqual([["78"], ["78"], ["78"], ["50"], ["74"], ["90"], ["51"]]);
  });

  it("writes each day's lead figure once in big numbers, with no key under them", () => {
    const c = tempsCard("big");
    expect(c.querySelector(".pl-key")).toBeNull();
    expect([...c.querySelectorAll(".pl-big-day")].map((d) => d.textContent!.match(/\d+/g))).toEqual([["78"], ["78"], ["78"], ["50"], ["74"], ["90"], ["51"]]);
  });
});
