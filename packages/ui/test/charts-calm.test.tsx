// Home's charts, calmer: each says a thing once, and "ran hot" looks the same wherever it shows.
import { cleanup, render, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { fixedOffset, weekEvenings, type HistoryPoint, type InsightContext } from "@rig/core";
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
