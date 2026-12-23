// Logs > Readings > Week, told as a story, on the demo PC.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { HistoryPoint, Range, RecordingInfo } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function open(route: string) {
  await act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); });
}

/** A PC Rig started watching an hour ago: an hour of readings, no week before. */
class NewToRig extends DemoClient {
  override async history(id: string, range: Range): Promise<HistoryPoint[]> {
    const now = Date.now();
    return (await super.history(id, range)).filter((p) => p.t >= now - 3_600_000);
  }
  // No background log either: the history is all there is.
  override watchRecordings(id: string, cb: (list: RecordingInfo[]) => void) { return super.watchRecordings(id, (list) => cb(list.filter((r) => !r.id.startsWith("bg-d-")))); }
}

describe("The week as a story", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; });
  afterEach(() => cleanup());

  it("opens the very entry in Events a sudden shutdown's row is about, not the top of the list", async () => {
    render(<RigApp client={new DemoClient({ stops: true })} />);
    await screen.findByText(/Things to look at/i);
    await open("logs");
    const list = await screen.findByRole("list", { name: "What happened this week" });
    const stop = within(list).getAllByRole("listitem").filter((li) => /^Turned off without shutting down/.test(li.querySelector(".row-title")!.textContent!)).pop()!;
    const day = stop.querySelector("time")!.getAttribute("datetime")!;
    fireEvent.click(within(stop).getByRole("button", { name: /^In Events/ }));
    const sheet = await screen.findByRole("dialog", { name: /Turned off without shutting down/ });
    expect(sheet.textContent).toContain(new Date(day).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }));
  });

  it("says what stood out, compares the week with the one before, and lists what happened", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0));
    try {
      render(<RigApp client={new DemoClient()} />);
      await screen.findByText(/Things to look at/i);
      await open("logs");
      const readings = await screen.findByRole("region", { name: "Readings" });
      // Logs opens on the week told as a story, with one switch at the end of the range row for every sensor instead.
      const spans = within(readings).getByRole("group", { name: "How far back" });
      expect(within(spans).getByRole("button", { name: "Week" }).getAttribute("aria-pressed")).toBe("true");
      const all = within(readings).getByRole("switch", { name: "All sensors" });
      expect(all.getAttribute("aria-checked")).toBe("false");

      const story = await within(readings).findByRole("region", { name: /^A normal week, except/ });
      // Recordings have their own view, so nothing arrives under the story to push it about.
      expect(screen.queryByRole("region", { name: "Recordings" })).toBeNull();
      // Wednesday's Cyberpunk evening took the graphics card close to its limit, and the driver reset during it.
      within(story).getByText("Cyberpunk 2077 ran hot yesterday and the graphics driver reset");
      const figures = within(story).getByLabelText("This week against the week before");
      expect(figures.textContent).toMatch(/Resting\d+°\d+° before/);
      expect(figures.textContent).toMatch(/Played\d+(\.5)? h\d+(\.5)? h last week/);
      expect(figures.textContent).toMatch(/Hottest89°\d+° last week/);
      within(story).getByRole("img", { name: "Graphics card temperature, last 7 days" });

      // One row per moment, newest first, with a grey line on what Rig saw and a way to it.
      const list = within(story).getByRole("list", { name: "What happened this week" });
      const titles = within(list).getAllByRole("listitem").map((li) => li.querySelector(".row-title")!.textContent);
      expect(titles).toEqual([
        "Cyberpunk 2077 took the graphics card to 89°C, and the graphics driver reset",
        "Discord crashed",
        // Two days before the reset, a blue screen (its dump points at the graphics driver: blue-screens.test.tsx).
        "Windows crashed (blue screen)",
        "Turned off NVIDIA Broadcast at startup",
      ]);
      // The reset and the blue screen each say how warm the card was then.
      expect(within(list).getAllByText(/^The graphics card was at \d+°C then, \d+° under its 90°C limit\.$/)).toHaveLength(2);
      within(list).getByText(/^The graphics card has rested at .*°C since/);
      // Nothing claims the change was the cause.
      expect(list.textContent).not.toMatch(/helped|because/i);

      fireEvent.click(within(list).getByRole("button", { name: "See the change" }));
      await screen.findByRole("heading", { level: 1, name: "Changes" });

      // Back on Logs, the switch shows the week's sensors, and a shorter span only has the sensors.
      await open("logs");
      const again = await screen.findByRole("region", { name: "Readings" });
      fireEvent.click(within(again).getByRole("switch", { name: "All sensors" }));
      await within(again).findByRole("img", { name: "Temperatures" });
      expect(within(again).queryByRole("region", { name: /^A normal week/ })).toBeNull();
      fireEvent.click(within(within(again).getByRole("group", { name: "How far back" })).getByRole("button", { name: "Day" }));
      expect(within(again).queryByRole("switch", { name: "All sensors" })).toBeNull();
      await within(again).findByRole("img", { name: "Temperatures" });
    } finally { vi.useRealTimers(); }
  });

  it("keys the temperature line and the games, names the line close to the limit where it runs, and keeps to three gridlines", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0));
    try {
      render(<RigApp client={new DemoClient()} />);
      await screen.findByText(/Things to look at/i);
      await open("logs");
      const story = await screen.findByRole("region", { name: /^A normal week, except/ });
      // The resting line says its own name on the chart, so the key only has what the chart doesn't name.
      expect(within(story).getByRole("list", { name: "Key" }).textContent).toBe("TemperatureGames");
      // The temperature is one line, not a wall of bars, and the time in games is marked under it.
      const plot = within(story).getByRole("img", { name: "Graphics card temperature, last 7 days" });
      expect(plot.querySelectorAll(".ws-line:not(.ws-line-hot)")).toHaveLength(1);
      expect(plot.querySelector(".ws-line")!.getAttribute("d")).toMatch(/^M[\d.]+ [\d.]+(L[\d.]+ [\d.]+)+/);
      expect(plot.querySelectorAll(".ws-play-foot").length).toBeGreaterThan(0);
      const chart = within(story).getByRole("img", { name: "Graphics card temperature, last 7 days" });
      expect(chart.querySelector(".chart-limit-label")!.textContent).toBe("Close to its limit");
      expect(chart.querySelectorAll(".chart-grid").length).toBeLessThanOrEqual(3);
      // The days are told apart by their names under the chart, not by a rule between each.
      expect(chart.querySelectorAll(".ws-day")).toHaveLength(0);
    } finally { vi.useRealTimers(); }
  });

  it("keeps the words on the line close to the limit clear of the temperature line and flags on a phone", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0));
    const width = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth")!;
    Object.defineProperty(Element.prototype, "clientWidth", { configurable: true, get: () => 320 });
    try {
      render(<RigApp client={new DemoClient()} />);
      await screen.findByText(/Things to look at/i);
      await open("logs");
      const story = await screen.findByRole("region", { name: /^A normal week, except/ });
      const chart = within(story).getByRole("img", { name: "Graphics card temperature, last 7 days" });
      const label = chart.querySelector<SVGTextElement>(".chart-limit-label")!;
      const right = Number(label.getAttribute("x")), base = Number(label.getAttribute("y"));
      // The label's box: about 6.5px a character at 12px, from its baseline up to its cap height.
      const box = { l: right - label.textContent!.length * 6.5, r: right, t: base - 11, b: base + 2 };
      // No point of the temperature line sits inside the label.
      for (const [, x, y] of chart.querySelector(".ws-line")!.getAttribute("d")!.matchAll(/[ML]([\d.]+) ([\d.]+)/g)) {
        const px = Number(x), py = Number(y);
        expect(px < box.l || px > box.r || py > box.b || py < box.t, `the line at ${px.toFixed(1)} runs through the label`).toBe(true);
      }
      for (const line of chart.querySelectorAll(".ws-flag line")) {
        const x = Number(line.getAttribute("x1"));
        expect(x < box.l || x > box.r, `a flag at ${x.toFixed(1)} runs through the label`).toBe(true);
      }
    } finally {
      Object.defineProperty(Element.prototype, "clientWidth", width);
      vi.useRealTimers();
    }
  });

  it("steps through the days with the arrow keys, and Enter opens that day's sensors", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0));
    try {
      render(<RigApp client={new DemoClient()} />);
      await screen.findByText(/Things to look at/i);
      await open("logs");
      const readings = await screen.findByRole("region", { name: "Readings" });
      const story = await within(readings).findByRole("region", { name: /^A normal week, except/ });
      const chart = within(story).getByRole("img", { name: "Graphics card temperature, last 7 days" });
      expect(chart.getAttribute("tabindex")).toBe("0");
      fireEvent.keyDown(chart, { key: "ArrowLeft" });
      expect(document.querySelector(".tip")!.textContent).toMatch(/^Today/);
      fireEvent.keyDown(chart, { key: "ArrowLeft" });
      // Yesterday's card says what happened that day too, as the flags over the chart do.
      expect(document.querySelector(".tip")!.textContent).toMatch(/^Wed, Nov 18Hottest89°.*driver reset/);
      fireEvent.keyDown(chart, { key: "Enter" });
      expect(await within(readings).findByRole("heading", { name: "Yesterday" })).toBeTruthy();
      expect(within(within(readings).getByRole("group", { name: "How far back" })).getByRole("button", { name: "Day" }).getAttribute("aria-pressed")).toBe("true");
    } finally { vi.useRealTimers(); }
  });

  it("follows the temperature unit picked in Settings", async () => {
    // The demo week depends on today's date, so pin it like the test above.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0));
    try {
      localStorage.setItem("rig.tempUnit", "f");
      render(<RigApp client={new DemoClient()} />);
      await screen.findByText(/Things to look at/i);
      await open("logs");
      const readings = await screen.findByRole("region", { name: "Readings" });
      const story = await within(readings).findByRole("region", { name: /^A normal week/ });
      const list = within(story).getByRole("list", { name: "What happened this week" });
      expect(list.textContent).toMatch(/°F/);
      // Figures only: the chart's own words sit beside its figures in the text, as in "180°" then "Close to its limit".
      expect(story.textContent).not.toMatch(/\d°C\b/);
    } finally { vi.useRealTimers(); }
  });

  // Rig started keeping readings an hour ago: the story says where they start, and claims no week and no week before.
  it("says where the readings start when Rig hasn't watched the whole week", { timeout: 15000 }, async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 19, 12, 20));
    try {
      render(<RigApp client={new NewToRig()} />);
      await screen.findByText(/Things to look at/i);
      await open("logs");
      const readings = await screen.findByRole("region", { name: "Readings" });
      const story = await within(readings).findByRole("region", { name: /so far/ }, { timeout: 8000 });
      expect(within(story).getByText(/^Readings start today at 1[12]:\d\d AM, when Rig began keeping them\.$/)).toBeTruthy();
      expect(within(story).queryByLabelText("This week against the week before")).toBeNull();
      expect(within(story).getByLabelText(/^Since today at 1[12]:\d\d AM$/).textContent).not.toMatch(/before|last week/);
      // Every sensor over the week is named by the readings too, not "Last 7 days".
      fireEvent.click(within(readings).getByRole("switch", { name: "All sensors" }));
      expect(await within(readings).findByRole("heading", { level: 2, name: /^Since 1[12]:\d\d AM$/ }, { timeout: 8000 })).toBeTruthy();
    } finally { vi.useRealTimers(); }
  });
});
