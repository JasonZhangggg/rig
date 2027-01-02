// How warm a part got this week, and where it usually sits in games and at rest.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { usualRange, type HistoryPoint } from "@rig/core";
import { AtTheLimit } from "./atTheLimit";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { readingsOf } = await import("./part-readings");
const { rangeWords } = await import("../src/pages/TempRange");

// Thursday morning, so the demo week holds Wednesday evening's Cyberpunk session and nothing is running now.
beforeEach(() => { location.hash = ""; localStorage.clear(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 10, 26, 10, 0)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

/** A part's week, on its page. */
function openPart(id: "cpu" | "gpu", client: DemoClient = new DemoClient()) {
  readingsOf(id, client);
  return screen.findByRole("region", { name: "Temperature this week" }, { timeout: 25000 });
}

describe("Temperature range", { timeout: 40000 }, () => {
  it("says how warm the graphics card got this week and where it usually sits", async () => {
    const box = await openPart("gpu", new AtTheLimit());
    // Atlas's card hit 90°C in Cyberpunk this week, at the 90°C it's made to run up to: in words, not only in red.
    // The week's readings come in after the box itself.
    await waitFor(() => expect(box.textContent).toMatch(/Hottest90°C, yesterday, at its limit/), { timeout: 25000 });
    expect(box.textContent).toMatch(/Usual in games\d+ to \d+°C, \d+° to spare/);
    expect(box.textContent).toMatch(/Usual at rest\d+ to \d+°C/);
  });

  it("is in the part's Full on Performance, over the time that picks its day", async () => {
    location.hash = "performance/gpu";
    render(<RigApp client={new DemoClient()} />);
    await screen.findByRole("heading", { name: "Temperature this week" }, { timeout: 10000 });
    fireEvent.click(screen.getByRole("radio", { name: "Day" }));
    expect(await screen.findByRole("heading", { name: "Today" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /RTX 4070/ })).toBeTruthy();
  });

  it("works the same for the processor", async () => {
    expect((await openPart("cpu")).textContent).toMatch(/Usual at rest/);
  });
});

describe("rangeWords", () => {
  const NOW = Date.now();
  const w = (n: number, gpu: number, busy: boolean): HistoryPoint[] =>
    Array.from({ length: n }, (_, i) => ({ t: NOW - (i + 1) * 600_000, cpu: 50, gpu, busy, game: busy ? "Baldur's Gate 3" : null }));
  const range = usualRange([...w(10, 40, false), ...w(10, 76, true)], "gpu", NOW);

  it("says a reading inside the usual game range is normal for a game, and one near the limit is near it", () => {
    expect(rangeWords("busy", 76, 88, range, "c")).toEqual({ title: "Normal for a game", sub: "Where it usually sits in games: 76°C." });
    expect(rangeWords("near", 84, 88, range, "c")).toEqual({ title: "Near its limit", sub: "It slows itself down from 88°C." });
    // NVIDIA's figure for a card is the hottest it's made to run, a little under where it slows down.
    expect(rangeWords("near", 84, 88, range, "c", false, true).sub).toBe("It's made to run up to 88°C.");
    // A limit that's only usual for cards like it, where the maker's figure isn't known, isn't said as a fact.
    expect(rangeWords("near", 84, 88, range, "c", true)).toEqual({ title: "Near its limit", sub: "Cards like it usually slow down near 88°C." });
    expect(rangeWords("over", 90, 88, range, "c", true).sub).toBe("Cards like it usually slow down near 88°C.");
    expect(rangeWords("resting", 40, 88, range, "f")).toEqual({ title: "Its usual resting temperature", sub: "It usually rests at 104°F and sits at 169°F in games." });
    expect(rangeWords("unknown", 60, 88, null, "c").title).toBe("Normal");
  });
});
