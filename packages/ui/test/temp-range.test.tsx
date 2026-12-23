// The graphics card's page shows its temperature on a ribbon from cool to its limit, against where it usually sits.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
const { rangeWords } = await import("../src/pages/TempRange");

// Thursday morning, so the demo week holds Wednesday evening's Cyberpunk session and nothing is running now.
beforeEach(() => { location.hash = ""; localStorage.clear(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 10, 26, 10, 0)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

async function openPart(name: RegExp, client: DemoClient = new DemoClient()) {
  location.hash = "pc";
  render(<RigApp client={client} />);
  fireEvent.click(await screen.findByRole("button", { name }, { timeout: 10000 }));
  fireEvent.click(screen.getByRole("tab", { name: "Heat" }));
  return screen.findByRole("region", { name: "Temperature" }, { timeout: 25000 });
}

describe("Temperature range", { timeout: 40000 }, () => {
  it("shows the graphics card against its limit and where it usually sits this week", async () => {
    const box = await openPart(/^Graphics card/, new AtTheLimit());
    // Atlas's card hit 90°C in Cyberpunk this week, at the 90°C it's made to run up to. The page's figures say
    // so once, apart from the reading now; the ribbon under them doesn't repeat them.
    // (The small heat line under the sentence is folded away on this tab, out of sight and hidden from screen readers.)
    const lede = document.querySelector(".part-lede")!;
    expect(lede.querySelector(".part-hl")!.getAttribute("aria-hidden")).toBe("true");
    expect(lede.querySelector(".lede")!.textContent).toMatch(/^\d+°C now, .+ load\. Its hottest this week was 90°C, yesterday in Cyberpunk 2077, past the 90°C it's made to run up to\.$/);
    expect(within(box).getAllByText("Now").length).toBeGreaterThan(0);
    expect(within(box).queryByText("Yesterday in Cyberpunk 2077.")).toBeNull();
    const ribbon = within(box).getByRole("img");
    expect(ribbon.getAttribute("aria-label")).toMatch(/^Now \d+°C\. Usually \d+°C to \d+°C in games\. Usually \d+°C to \d+°C at rest\. It's made to run up to 90°C\.$/);
    for (const zone of ["Cool", "Normal", "Warm", "Near the limit"]) within(box).getByText(zone);
    const key = within(box).getByText("Hottest this week").closest("dl")!;
    // Past the limit in words, not only in red.
    expect(key.textContent).toMatch(/Hottest this week90°C, yesterday, at its limit/);
    expect(key.textContent).toMatch(/Usual in games\d+ to \d+°C, \d+° to spare/);
    expect(key.textContent).toMatch(/Usual at rest\d+ to \d+°C/);
  });

  it("names three degrees under the ribbon, and Tab and the arrow keys read each mark on it", async () => {
    const box = await openPart(/^Graphics card/);
    // The zone words say what each stretch means, so the scale only needs its two ends and the limit.
    const ticks = [...box.querySelectorAll(".trange-ticks span")].map((t) => t.textContent);
    expect(ticks).toHaveLength(3);
    expect(ticks[1]).toBe("90°");
    const ribbon = within(box).getByRole("img");
    expect(ribbon.getAttribute("tabindex")).toBe("0");
    const card = () => document.querySelector(".tip")?.textContent;
    fireEvent.keyDown(ribbon, { key: "ArrowRight" });
    expect(card()).toMatch(/^Usual at rest\d+ to \d+°C$/);
    fireEvent.keyDown(ribbon, { key: "ArrowRight" });
    expect(card()).toMatch(/^Usual in games\d+ to \d+°C$/);
    fireEvent.keyDown(ribbon, { key: "End" });
    expect(card()).toMatch(/^Now\d+°C$/);
    fireEvent.keyDown(ribbon, { key: "Escape" });
    expect(card()).toBeUndefined();
  });

  it("opens the part's day on Logs from See history", async () => {
    const box = await openPart(/^Graphics card/);
    fireEvent.click(within(box).getByRole("button", { name: "See history" }));
    await waitFor(() => expect(location.hash).toBe("#logs"));
    const when = within(await screen.findByRole("group", { name: "How far back" }, { timeout: 10000 }));
    expect(when.getByRole("button", { name: "Day" }).getAttribute("aria-pressed")).toBe("true");
    const show = await screen.findByRole("button", { name: /^Show/ }, { timeout: 10000 });
    expect(show.textContent).toMatch(/Graphics card/);
  });

  it("works the same for the processor", async () => {
    const box = await openPart(/^Processor/);
    expect(within(box).getByRole("img").getAttribute("aria-label")).toMatch(/It slows itself down from \d+°C\.$/);
    // The room left, once, as the page's verdict under the processor's name: "22° to spare at its hottest".
    expect(screen.getAllByText(/^\d+° (to spare|over its limit)( now| at its hottest)$/)).toHaveLength(1);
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
