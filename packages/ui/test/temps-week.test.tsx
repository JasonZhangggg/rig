// The week's temperatures on Home: columns a degree apart read as level, and the small chart says each day's figure.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { DayTemps, WeekTemps } from "@rig/core";
import { TempsCard } from "../src/pages/overview/TempsCard";

const DAY = 86_400_000;
const weekOf = (peaks: number[]): WeekTemps => ({
  subject: "gpu",
  days: peaks.map((peak, i): DayTemps => ({ day: Date.UTC(2026, 11, 3) + i * DAY, idle: 46, typical: 69, peak, hot: false })),
  peak: Math.max(...peaks),
});
const drops = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>(".pl-cap-col:not(.pl-cap-key)")].map((c) => Number(c.style.getPropertyValue("--lift")));

describe("Temperatures this week", () => {
  afterEach(cleanup);

  // A day at 83° sat a step below six days at 84°, and read as a column out of line.
  it("keeps days within a couple of degrees of the hottest level with it", () => {
    const { container } = render(<TempsCard temps={weekOf([83, 84, 84, 82, 84, 84, 84])} name="Atlas" />);
    expect(drops(container)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it("still sets a clearly cooler day lower", () => {
    const { container } = render(<TempsCard temps={weekOf([84, 84, 70, 84, 84, 84, 84])} name="Atlas" />);
    const lifts = drops(container);
    expect(lifts[2]).toBeGreaterThan(0);
    expect(lifts.filter((_, i) => i !== 2)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  // The small chart drew seven bars of near equal height with no figures, which told nothing.
  it("writes each day's peak over its bar in the small chart", () => {
    const { container } = render(<TempsCard temps={weekOf([83, 84, 84, 82, 84, 84, 84])} name="Atlas" compact />);
    const figures = [...container.querySelectorAll(".pl-strip > span > b")].map((b) => b.textContent);
    expect(figures).toEqual(["83", "84", "84", "82", "84", "84", "84"]);
  });

  // Today with no readings yet left its column blank, so its bar grew and its figure fell out of line with the rest.
  it("marks a day with no readings yet in the big numbers", () => {
    const temps = weekOf([83, 84, 84, 82, 84, 84, 84]);
    temps.days[6] = { ...temps.days[6], idle: null, typical: null, peak: null } as unknown as DayTemps;
    const { container } = render(<TempsCard temps={temps} name="Atlas" style="big" />);
    const today = container.querySelector(".pl-big-day.today")!;
    expect(today.querySelector("b")!.textContent).toBe("–");
    expect(today.textContent).toBe(today.querySelector("small")!.textContent + "–");
  });
});
