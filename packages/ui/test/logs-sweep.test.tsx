// Logs, looked at closely: what each view says and where things sit as you move through it.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function open(route: string) {
  await act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); });
}

async function start(client = new DemoClient()) {
  render(<RigApp client={client} />);
  await screen.findByText(/Things to look at/i);
  return client;
}

/** Readings over a stretch, every sensor. */
async function readingsOver(span: string) {
  await open("logs");
  const readings = await screen.findByRole("region", { name: "Readings" });
  fireEvent.click(within(readings).getByRole("switch", { name: "All sensors" }));
  fireEvent.click(within(within(readings).getByRole("group", { name: "How far back" })).getByRole("button", { name: span }));
  await within(readings).findByRole("img", { name: "Temperatures" });
  return readings;
}

beforeEach(() => {
  location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {};
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 19, 9, 0));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Logs, Readings", () => {
  // Over a month, "Wed 8:50 PM" could be any of four Wednesdays.
  it("says the date of a moment over a month, not only its weekday", async () => {
    await start();
    const readings = await readingsOver("Month");
    const parts = within(readings).getByRole("region", { name: "Parts" });
    const highs = within(parts).getAllByText(/^Highest /).map((e) => e.textContent ?? "");
    expect(highs.length).toBeGreaterThan(0);
    for (const h of highs) expect(h).toMatch(/ at [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2}\s?[AP]M/);
    // The time under the crosshair says the date too.
    const chart = within(readings).getByRole("img", { name: "Temperatures" });
    fireEvent.keyDown(chart, { key: "ArrowLeft" });
    const pill = chart.closest(".ln-lane")!.querySelector(".ln-when text")!;
    expect(pill.textContent).toMatch(/^[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2}\s?[AP]M$/);
  });

  // Each look drew twice, its stretch and a line at the moment it was asked for, two grey lines a few pixels apart that
  // ran through the limit's words.
  it("draws each closer look once, under the limit's words", async () => {
    // The demo's closer looks follow its events, which run up to today.
    vi.useRealTimers();
    await start();
    const readings = await readingsOver("Month");
    // The background log, which holds the looks, is read after the chart first draws.
    await waitFor(() => expect(readings.querySelectorAll(".ln-band.look").length).toBeGreaterThan(0), { timeout: 4000 });
    const chart = within(readings).getByRole("img", { name: "Temperatures" });
    expect(chart.querySelectorAll("line.ln-mark")).toHaveLength(0);
    // The limit's words come after every line and band, so they're drawn over them.
    const label = chart.querySelector("text.chart-limit-label")!;
    expect(label.textContent).toMatch(/limit$/);
    const drawn = [...chart.querySelectorAll(".ln-line, .ln-band, .ln-cross")];
    for (const el of drawn) expect(el.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // Changing how far back moved the chart: the week's switch came and went (a row of its own on a phone), where the
  // readings came from took a line only sometimes, and a day's arrows sat either side of a name that changed length.
  it("keeps the head over the chart in place as you change how far back", async () => {
    await start();
    const readings = await readingsOver("Day");
    const bar = within(readings).getByRole("group", { name: "How far back" }).parentElement!;
    // The switch keeps its place, out of sight and out of reach.
    const hidden = bar.querySelector<HTMLElement>("[role=switch]")!;
    expect(hidden.getAttribute("aria-hidden")).toBe("true");
    expect(hidden.tabIndex).toBe(-1);
    expect(within(readings).queryByRole("switch", { name: "All sensors" })).toBeNull();
    // Both arrows come before the day's name, so neither moves as it changes from "Today" to "Wednesday, Nov 18".
    const title = await within(readings).findByRole("heading", { name: "Today" });
    for (const arrow of ["Day before", "Day after"]) {
      expect(within(title.parentElement!).getByRole("button", { name: arrow }).compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // Where the readings came from has its place on a stretch that has nothing to say about it, too.
    fireEvent.click(within(within(readings).getByRole("group", { name: "How far back" })).getByRole("button", { name: "Last night" }));
    expect(within(readings).getByRole("heading", { name: "Last night" }).parentElement!.querySelector(".rd-source")).not.toBeNull();
    fireEvent.click(within(within(readings).getByRole("group", { name: "How far back" })).getByRole("button", { name: "Week" }));
    within(readings).getByRole("switch", { name: "All sensors" });
  });

  // A part's row swapped the page for its charts, and the only way back was the Show menu.
  it("goes back to the whole PC from a part's charts, by its button or Escape", async () => {
    await start();
    const readings = await readingsOver("Day");
    const parts = await within(readings).findByRole("region", { name: "Parts" });
    fireEvent.click(within(parts).getAllByRole("button").find((b) => b.textContent!.startsWith("Graphics card"))!);
    expect(within(readings).queryByRole("region", { name: "Parts" })).toBeNull();
    const back = within(readings).getByRole("button", { name: "Whole PC" });
    // The row pressed is gone, so the keyboard lands on the way back.
    expect(document.activeElement).toBe(back);
    fireEvent.keyDown(back, { key: "Escape" });
    const again = within(readings).getByRole("region", { name: "Parts" });
    expect(document.activeElement?.textContent).toMatch(/^Graphics card/);
    expect(within(readings).queryByRole("button", { name: "Whole PC" })).toBeNull();
    fireEvent.click(within(again).getAllByRole("button").find((b) => b.textContent!.startsWith("Processor"))!);
    fireEvent.click(within(readings).getByRole("button", { name: "Whole PC" }));
    within(readings).getByRole("region", { name: "Parts" });
  });

  // With nothing found the list said "Nothing matches" over the card that already said so.
  it("opens no list of sensors when a search finds none", async () => {
    await start();
    const readings = await readingsOver("Day");
    const box = within(readings).getByRole("combobox", { name: "Find a sensor" });
    fireEvent.change(box, { target: { value: "core 3" } });
    within(readings).getByRole("dialog", { name: "Sensors" });
    fireEvent.change(box, { target: { value: "zzzz" } });
    expect(within(readings).queryByRole("dialog", { name: "Sensors" })).toBeNull();
    within(readings).getByText(/^No sensor matches/);
    within(readings).getByText("0 of", { exact: false });
  });

  // Charts swapped in a single frame. A new stretch draws its lines in once; a new chart only crossfades.
  it("draws a new stretch's lines in, but not a new chart's", async () => {
    await start();
    const readings = await readingsOver("Day");
    fireEvent.click(within(within(readings).getByRole("group", { name: "How far back" })).getByRole("button", { name: "Month" }));
    await waitFor(() => expect(within(readings).getByRole("heading", { name: "Last 30 days" })).toBeTruthy());
    await waitFor(() => expect(within(readings).getByRole("img", { name: "Temperatures" }).querySelector(".ln-reveal")).not.toBeNull());
    fireEvent.click(within(within(readings).getByRole("group", { name: "Chart" })).getByRole("button", { name: "Usage" }));
    const usage = within(readings).getByRole("img", { name: "Usage" });
    expect(usage.querySelector(".ln-reveal")).toBeNull();
    expect(usage.closest(".ln")).not.toBeNull();
  });
});

describe("Logs, the week", () => {
  /** Lays the page out `width` wide; jsdom lays nothing out. */
  function wide(width: number) {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => width });
  }
  afterEach(() => { delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth; });

  async function week() {
    await start();
    await open("logs");
    const readings = await screen.findByRole("region", { name: "Readings" });
    return within(readings).findByRole("img", { name: "Graphics card temperature, last 7 days" });
  }

  // One letter a day put "S S" and "T W T" side by side, and the last day said "Now" where the wide chart says "Today".
  it("names each day on a phone so no two read the same", async () => {
    wide(360);
    const chart = await week();
    const days = [...chart.querySelectorAll(".ws-dayname")].map((d) => d.textContent);
    expect(days).toEqual(["Fr", "Sa", "Su", "Mo", "Tu", "We", "Today"]);
  });

  // Beside the day, the card sat over the next day's line and the resting line's words.
  it("puts a day's card above that day", async () => {
    wide(900);
    const chart = await week();
    const box = { left: 100, top: 300, width: 900, height: 280 };
    chart.getBoundingClientRect = () => ({ ...box, x: box.left, y: box.top, right: box.left + box.width, bottom: box.top + box.height, toJSON: () => ({}) });
    fireEvent.keyDown(chart, { key: "End" });
    const card = await waitFor(() => { const c = document.querySelector<HTMLElement>(".tip"); expect(c).not.toBeNull(); return c!; });
    await waitFor(() => expect(card.style.left).not.toBe("-9999px"));
    // Above the plot, not level with its middle.
    expect(parseFloat(card.style.top)).toBeLessThan(box.top + box.height * 0.3);
    // Centred on Today, the last of seven columns.
    expect(Math.abs(parseFloat(card.style.left) - (box.left + box.width * 13 / 14))).toBeLessThan(6);
  });
});

describe("Logs, a recording under way", () => {
  // The row said "Recording now." over "Recording. A recording you started from Logs." with nothing of how far along
  // it was, and its page was titled by that sentence and kept its readings under an empty "What Rig found".
  it("shows how far along it is, and its readings first", async () => {
    vi.useRealTimers();
    await start();
    await open("recorded");
    fireEvent.click(await screen.findByRole("button", { name: "Record" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "15 minutes" }));
    const list = await screen.findByRole("region", { name: "Recordings" });
    const row = (await within(list).findByText("Recording now.")).closest("li")!;
    expect(row.querySelector(".row-meta")!.textContent).toBe("Started from Logs. 15 min left.");
    within(row).getByRole("progressbar", { name: "Recording progress" });
    // Started with the list open, it arrives as new; the ones already there stay as they were.
    expect(row.classList.contains("row-new")).toBe(true);
    expect(within(list).getAllByRole("listitem").filter((li) => li !== row && li.classList.contains("row-new"))).toEqual([]);

    fireEvent.click(within(row).getByRole("button", { name: /^Open: / }));
    await screen.findByRole("heading", { level: 1, name: "Recording now" });
    const chart = await screen.findByRole("img", { name: "Temperatures during the recording" }, { timeout: 10000 });
    const found = screen.getByRole("heading", { name: "What Rig found" });
    expect(chart.compareDocumentPosition(found) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }, 15000);
});

describe("Logs, live", () => {
  // Just after Rig opens, the live chart has a few seconds of readings at its right end, and a time far left of them.
  it("puts no times under the empty part of the chart before the first reading", async () => {
    vi.useRealTimers();
    await start();
    await open("logs");
    const readings = await screen.findByRole("region", { name: "Readings" });
    fireEvent.click(within(within(readings).getByRole("group", { name: "How far back" })).getByRole("button", { name: "Now" }));
    const chart = await within(readings).findByRole("img", { name: "Temperatures" });
    const lane = chart.closest(".ln")!;
    // Wait for a line, then read where it starts and where the times sit.
    await waitFor(() => expect(chart.querySelector("path[d^='M']")).not.toBeNull(), { timeout: 8000 });
    const start0 = Math.min(...[...chart.querySelectorAll("path")].map((p) => /^M\s*([\d.-]+)/.exec(p.getAttribute("d") ?? "")?.[1]).filter((v) => v != null).map(Number));
    // The readings so far sit in the right half of the 900-wide chart.
    expect(start0).toBeGreaterThan(450);
    const ticks = [...lane.querySelectorAll(".ln-axis text.chart-tick")].map((t) => Number(t.getAttribute("x")));
    expect(ticks.filter((x) => x < start0 - 1)).toEqual([]);
  }, 20000);
});

describe("Logs, Events", () => {
  // "Updates as Windows logs" read as half a sentence; a quiet month was one grey line, as easily read as a failure.
  it("says the log is live", async () => {
    await start();
    await open("events");
    const log = await screen.findByRole("region", { name: "Log" });
    within(log).getByText("Live");
  });

  it("shows a quiet month as good news", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    await start();
    await open("events");
    const quiet = await screen.findByText("Nothing logged on Pebble in the last 30 days.");
    expect(quiet.querySelector(".lv-none-mark svg")).not.toBeNull();
  });
});
