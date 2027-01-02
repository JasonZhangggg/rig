// What the person sees of their PC's history in an answer: each row's name and figures, the one to look at first, and
// days nothing is known of told apart from days with none.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BarsVisual, ColumnsVisual, PairsVisual, Visual } from "@rig/core";

vi.mock("../src/state", async (original) => ({ ...(await original<typeof import("../src/state")>()), useTempUnit: () => unit, useTempText: () => (s: string) => s, useActions: () => null }));
let unit: "c" | "f" = "c";

const { VisualCard } = await import("../src/pages/chat/visuals/VisualCard");
const show = (visual: Visual) => { render(<VisualCard visual={visual} />); return screen.getByRole("figure"); };
/** How far a row's bar reaches along its track. */
const reach = (el: Element) => (el.querySelector<HTMLElement>(".bar i") ?? el.querySelector("i")!).style.getPropertyValue("--w");

beforeEach(() => { unit = "c"; });
afterEach(cleanup);

describe("before and after", () => {
  const v: PairsVisual = { kind: "pairs", title: "Graphics card temperature", sub: "Cleaned Sat, Nov 14", unit: "temp", was: "Before", now: "After", rows: [{ name: "In League of Legends", was: 80, now: 72, lead: true }, { name: "When idle", was: 40, now: 36 }] };

  it("names each use with both its figures, on one scale", () => {
    const [game, idle] = within(show(v)).getAllByRole("listitem");
    expect(game.textContent).toBe("In League of LegendsBefore80°CAfter72°C");
    expect(idle.textContent).toBe("When idleBefore40°CAfter36°C");
    expect([...idle.querySelectorAll<HTMLElement>(".bar i")].map((i) => i.style.getPropertyValue("--w"))).toEqual(["50.0%", "45.0%"]);
    screen.getByText("Cleaned Sat, Nov 14");
  });

  it("shows the person's own unit", () => {
    unit = "f";
    expect(within(show(v)).getAllByRole("listitem")[0].textContent).toContain("Before176°FAfter162°F");
  });
});

describe("bars", () => {
  const heat: BarsVisual = { kind: "bars", title: "Graphics card at its hottest, by game", unit: "temp", rows: [{ name: "Cyberpunk 2077", v: 92, of: 90, usual: 84, look: true, lead: true }, { name: "League of Legends", v: 45, of: 90, usual: 40 }] };

  it("runs each to the limit, named once, and never past the end", () => {
    const card = show(heat), rows = within(card).getAllByRole("listitem");
    within(card).getByText("90°C limit");
    expect(rows[0].textContent).toBe("Cyberpunk 207784°C typical92°C");
    expect(rows.map(reach)).toEqual(["100.0%", "50.0%"]);
    expect(rows[0].className).toBe("is-look");
  });

  it("gives each part's own limit, and says a typical one is about", () => {
    const rows = within(show({ kind: "bars", title: "Temperatures", unit: "temp", rows: [{ name: "Graphics card", v: 60, of: 90, lead: true }, { name: "Drive", v: 40, of: 80, guess: true }] })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual(["Graphics card60°Cof 90°C", "Drive40°Cof about 80°C"]);
  });

  it("says so when the one limit they share is only typical", () => {
    show({ ...heat, rows: heat.rows.map((r) => ({ ...r, guess: true as const })) });
    screen.getByText("Usual limit, about 90°C");
  });

  it("shows a game's name as the text it is, and sizes hours by the longest", () => {
    const name = "<b>Half</b> & <script>Life</script>";
    const card = show({ kind: "bars", title: "Hours played, by game", unit: "hours", rows: [{ name, v: 8, lead: true }, { name: "Portal", v: 2 }] }), rows = within(card).getAllByRole("listitem");
    within(card).getByText(name);
    expect(card.querySelector("script")).toBeNull();
    expect(rows.map(reach)).toEqual(["100.0%", "25.0%"]);
  });
});

describe("columns", () => {
  const day = 864e5, first = new Date(2026, 10, 11).getTime();
  const v: ColumnsVisual = { kind: "columns", title: "Hours played each day", unit: "hours", each: "day", lead: 2, cols: [null, 0, 4, 1].map((x, i) => ({ t: first + i * day, v: x })) };

  it("labels only the lead and the two ends, and tells a day of none from one it knows nothing of", () => {
    const card = show(v), plot = within(card).getByRole("img", { name: "Hours played each day" });
    expect(card.querySelector(".viz-cols-lead")!.textContent).toBe("4 hours Fri, Nov 13");
    expect(card.querySelector(".lp-ends")!.textContent).toBe("Wed, Nov 11Sat, Nov 14");
    expect([...plot.children].map((c) => c.className)).toEqual(["is-unknown", "", "is-lead", ""]);
    expect([...plot.children].slice(1).map(reach)).toEqual(["0.0%", "100.0%", "25.0%"]);
    screen.getByText("Nothing was recorded on these days");
  });

  it("reads a day under the arrow keys", () => {
    show(v);
    const plot = screen.getByRole("img", { name: "Hours played each day" });
    fireEvent.keyDown(plot, { key: "ArrowRight" });
    expect(screen.getByRole("status").textContent).toBe("Nothing recordedWed, Nov 11");
    fireEvent.keyDown(plot, { key: "ArrowRight" });
    expect(screen.getByRole("status").textContent).toBe("NoneThu, Nov 12");
  });

  it("leaves the key out when every day is known", () => {
    show({ ...v, cols: v.cols.slice(1), lead: 1 });
    expect(screen.queryByText("Nothing was recorded on these days")).toBeNull();
  });
});
