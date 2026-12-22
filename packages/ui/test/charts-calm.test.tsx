// Home's charts, calmer: each says a thing once, and "ran hot" looks the same wherever it shows.
import { cleanup, render, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { fixedOffset, weekEvenings, type DayTemps, type FanTrend, type HistoryPoint, type InsightContext, type WeekTemps } from "@rig/core";
import { DayByDay } from "../src/pages/overview/DayByDay";
import { FansCard } from "../src/pages/overview/FansCard";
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
const week = () => render(<WeekCard week={weekEvenings(evenings, ctx)} recorded name="Atlas" />).container;
const dayOf = (c: HTMLElement, game: string) => [...c.querySelectorAll<HTMLElement>(".ev-day")].find((r) => r.textContent!.includes(game))!;

describe("Evenings this week", () => {
  afterEach(cleanup);

  it("says a sitting ran hot in words after the warm mark, under its block", () => {
    const wed = dayOf(week(), "Cyberpunk 2077");
    const said = wed.querySelector<HTMLElement>(".ev-hot")!;
    expect(said.previousElementSibling!.classList).toContain("hot");
    expect(said.textContent).toBe("ran hot");
    expect(said.querySelector(".warm-mark")).not.toBeNull();
  });

  // The bars added an evening up and dropped its clock, so "I played late on Wednesday" took a hover to see.
  it("draws the evening's clock: hours down the side from 6 PM, each sitting placed when it ran", () => {
    const c = week();
    const hours = [...c.querySelectorAll(".ev-hours > li")].map((l) => l.textContent!.replace(/\s/g, " "));
    expect(hours).toEqual(["6 PM", "7 PM", "8 PM", "9 PM", "10 PM", "11 PM", "12 AM"]);
    expect(c.querySelectorAll(".ev-s")).toHaveLength(2);
    expect(dayOf(c, "Cyberpunk 2077").querySelector<HTMLElement>(".ev-s")!.style.getPropertyValue("--y")).toBe(String(1 / 6));
  });

  it("says a sitting ran hot in words after the warm mark under its dial, on the clock", () => {
    const c = render(<WeekCard week={weekEvenings(evenings, ctx)} recorded name="Atlas" style="clock" />).container;
    const wed = [...c.querySelectorAll<HTMLElement>(".evd-dial")].find((d) => d.textContent!.includes("Cyberpunk 2077"))!;
    const said = wed.querySelector<HTMLElement>(".evd-note")!;
    expect(said.textContent).toBe("ran hot");
    expect(within(said).getByText("ran hot").querySelector(".warm-mark")).not.toBeNull();
  });

  it("keeps a line of the week's hours by game under the grid", () => {
    const key = within(week()).getByRole("list", { name: "Games" });
    expect(within(key).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Cyberpunk 2077 4 h", "Counter-Strike 2 2.5 h"]);
  });

  it("leaves the line out when the week had one game, as it would only repeat the total", () => {
    const one = render(<WeekCard week={weekEvenings(evenings.filter((p) => p.game === "Cyberpunk 2077"), ctx)} recorded name="Atlas" />).container;
    expect(within(one).queryByRole("list", { name: "Games" })).toBeNull();
  });
});

const SLICE = 6 * 3_600_000;
/** Four days of six-hour slices, the fastest at 2,494 rpm, one slice with no reading. */
const fanTrend = (): FanTrend => {
  const rpms = [900, 950, 1200, 0, 920, 980, 2494, 940, 910, 930, 1800, 960, 900, 950, 990, 1000];
  return { scale: 2494, columns: rpms.map((rpm, i) => ({ from: Date.UTC(2026, 11, 6) + i * SLICE, rpm: rpm || null, level: rpm ? rpm / 2494 : null })) };
};
const twoFans = [{ label: "Fan 1", rpm: 809, max: 2500 }, { label: "Fan 2", rpm: 921, max: 2500 }];

describe("Fans", () => {
  afterEach(cleanup);

  for (const style of ["bars", "dots"] as const) {
    it(`names the top speed once, over its ${style === "bars" ? "bar" : "column"}, with no line under the chart`, () => {
      const c = render(<FansCard fans={twoFans} trend={fanTrend()} style={style} />).container;
      expect(within(c).getByText("2,494 rpm")).toBeTruthy();
      expect(within(c).queryByText(/Taller is faster|More dots, faster|Top speed/)).toBeNull();
    });
  }

  it("shows the fastest fan now, and not the slowest, whose speed changes every reading", () => {
    const c = render(<FansCard fans={twoFans} trend={fanTrend()} style="bars" />).container;
    expect(within(c).getByText("Fan 2, fastest now")).toBeTruthy();
    expect(within(c).queryByText(/slowest now/)).toBeNull();
  });
});

const DAY = 86_400_000;
/** A graphics card's week, Wednesday at 90° against a limit of 88°. */
const temps = (peaks = [78, 78, 78, 50, 74, 90, 51]): WeekTemps => ({
  subject: "gpu",
  days: peaks.map((peak, i): DayTemps => ({ day: Date.UTC(2026, 11, 4) + i * DAY, idle: 46, typical: Math.min(peak, 69), peak, hot: peak >= 84 })),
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

  it("leaves each evening's hours to its bar's length and its card in Day by day", () => {
    const c = render(<DayByDay temps={temps()} evenings={weekEvenings(evenings, ctx)} name="Atlas" />).container;
    const sun = [...c.querySelectorAll<HTMLElement>(".dd-day")].find((d) => d.textContent!.includes("Counter-Strike 2"))!;
    const seen = [...sun.querySelectorAll<HTMLElement>(":scope > :not(.sr-only)")].map((e) => e.textContent).join(" ");
    expect(seen).toBe("Sun Counter-Strike 2 78°");
  });

  it("writes each day's lead figure once in big numbers, with no key under them", () => {
    const c = tempsCard("big");
    expect(c.querySelector(".pl-key")).toBeNull();
    expect([...c.querySelectorAll(".pl-big-day")].map((d) => d.textContent!.match(/\d+/g))).toEqual([["78"], ["78"], ["78"], ["50"], ["74"], ["90"], ["51"]]);
  });
});
