// Logs and Games: each chart, track, strip and bar answers a hover (or focus, or tap) with the shared card.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

// jsdom has no PointerEvent; the cards close on a mouse leaving, so the test needs one that carries pointerType.
if (typeof window.PointerEvent === "undefined") {
  class PointerEvent extends MouseEvent {
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerType = init.pointerType ?? ""; }
  }
  (window as unknown as { PointerEvent: unknown }).PointerEvent = PointerEvent;
}

const card = () => document.querySelector(".tip");
const text = () => card()?.textContent ?? "";
const mouse = (el: Element) => fireEvent.pointerEnter(el, { pointerType: "mouse" });
const leave = (el: Element) => fireEvent.pointerLeave(el, { pointerType: "mouse" });

async function open(route: string) {
  await act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); });
}

async function start() {
  render(<RigApp client={new DemoClient()} />);
  await screen.findByText(/Things to look at/i);
}

async function openCyberpunk() {
  location.hash = "games";
  render(<RigApp client={new DemoClient()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Month" }));
  await screen.findByText("Games this month");
  fireEvent.click(within(await screen.findByRole("list", { name: "Games" })).getAllByRole("button").find((r) => r.textContent!.includes("Cyberpunk 2077"))!);
  return screen.findByRole("region", { name: "When it got hot" });
}

describe("hover cards in Logs", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; });
  afterEach(() => cleanup());

  it("reads the week a day at a time: its hottest, resting and time played", async () => {
    // The setup's clock already moves on its own; this test sets it to the week the story test reads.
    const was = new Date();
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0));
    try {
      await start();
      await open("logs");
      const readings = await screen.findByRole("region", { name: "Readings" });
      fireEvent.click(within(within(readings).getByRole("group", { name: "How far back" })).getByRole("button", { name: "Week" }));
      const chart = await within(readings).findByRole("img", { name: "Graphics card temperature, last 7 days" });

      fireEvent.keyDown(chart, { key: "ArrowLeft" });
      await waitFor(() => expect(card()).not.toBeNull());
      expect(text()).toMatch(/^Today/);
      fireEvent.keyDown(chart, { key: "ArrowLeft" });
      expect(text()).toMatch(/^Wed, Nov 18Hottest\d+°Resting\d+°/);
      // A day that ran close to the limit says how close.
      let found = false;
      for (let i = 0; i < 7 && !found; i++) {
        fireEvent.keyDown(chart, { key: i === 0 ? "Home" : "ArrowRight" });
        found = /\d+° (under|over) its limit$|At its limit$/.test(text());
      }
      expect(found).toBe(true);
      fireEvent.keyDown(chart, { key: "Escape" });
      expect(card()).toBeNull();
    } finally { vi.setSystemTime(was); }
  });

  it("reads the recording that caught the black screen at a moment, with how near the limit it was", async () => {
    await start();
    await open("recorded");
    fireEvent.click(await screen.findByRole("button", { name: /Watch temperatures, load and Windows events while you play/ }));
    await screen.findByRole("heading", { level: 1, name: "The black screen, caught" });
    const svg = screen.getByRole("img", { name: /^Graphics card temperature during the recording/ });
    fireEvent.keyDown(svg, { key: "Home" });
    await waitFor(() => expect(card()).not.toBeNull());
    expect(text()).toMatch(/^\d{1,2}:\d{2}\s?[AP]MGraphics card\d+°$/);
    fireEvent.keyDown(svg, { key: "End" });
    expect(text()).toMatch(/^\d{1,2}:\d{2}\s?[AP]MGraphics card\d+°(\d+° under its limit|At its limit|\d+° over its limit|\d+° above your normal)$/);
  });

  it("reads a part's track: now, its stretch, its usual and where it slows down", async () => {
    await start();
    await open("logs");
    fireEvent.click(await screen.findByRole("button", { name: "Now" }));
    const parts = await screen.findByRole("region", { name: "Parts" });
    const row = within(parts).getAllByRole("button").find((b) => b.textContent!.startsWith("Graphics card"))!;
    mouse(row.querySelector(".pbp-track")!);
    expect(text()).toMatch(/^Graphics cardNow\d+°CLowest to highest\d+°C( to \d+°C)?Usual this week\d+°C to \d+°CSlows down at\d+°C$/);
    leave(row.querySelector(".pbp-track")!);
    expect(card()).toBeNull();
  });

  it("reads a sensor's lowest to highest bar", async () => {
    const mm = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia;
    try {
      await start();
      await open("logs");
      fireEvent.click(await screen.findByRole("button", { name: "Now" }));
      const parts = await screen.findByRole("region", { name: "Parts" });
      fireEvent.click(within(parts).getAllByRole("button").find((b) => b.textContent!.startsWith("Graphics card"))!);
      const table = await screen.findByRole("table", { name: /Temperatures, every sensor$/ });
      const bar = table.querySelector(".ln-track > span");
      expect(bar).not.toBeNull();
      mouse(bar!);
      expect(text()).toMatch(/^.+(Slows down at\d+°C|Range\d+°C to \d+°C)/);
    } finally {
      window.matchMedia = mm;
    }
  });

  it("lists a day's entries on the strip, with when each happened", async () => {
    await start();
    await open("events");
    const strip = await screen.findByRole("group", { name: "Last 30 days" });
    const day = within(strip).getByRole("button", { name: /1 entry: Turned off without shutting down/ });
    mouse(day);
    expect(text()).toMatch(/^\w{3}, \w{3} \d{1,2}Turned off without shutting down\d{1,2}:\d{2}\s?[AP]M$/);
    leave(day);
    const quiet = within(strip).getAllByRole("button").find((b) => /nothing logged/.test(b.getAttribute("aria-label")!))!;
    fireEvent.focus(quiet);
    expect(text()).toMatch(/Nothing logged$/);
  });
});

describe("hover cards in Games", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; });
  afterEach(() => cleanup());

  it("reads a game's hours bar as its share of all play", async () => {
    location.hash = "games";
    render(<RigApp client={new DemoClient()} />);
    const list = await screen.findByRole("list", { name: "Games" });
    mouse(list.querySelector(".gm-hours")!);
    expect(text()).toMatch(/^.+Of all play\d+%Longest session[\d.]+ h$/);
  });

  it("reads a session's square: how far in, its hottest and how near the limit", async () => {
    const heat = await openCyberpunk();
    mouse(heat.querySelector(".hq-hot")!);
    expect(text()).toMatch(/^(First 10 min|.+ in)Hottest\d+°C(\d+°C under its limit|At its limit|\d+°C over its limit)$/);
    mouse(heat.querySelector(".hq-cool, .hq-normal")!);
    expect(text()).toMatch(/^(First 10 min|.+ in)Hottest\d+°C$/);
  });

  it("gives what tuning changes, since both frame rates are printed beside the bars", async () => {
    await openCyberpunk();
    const rows = document.querySelectorAll(".game .bar-row");
    mouse(rows[0]);
    expect(text()).toMatch(/^What tuning changesAverage\+\d+ fpsWorst moments\+\d+ fps$/);
    mouse(rows[1]);
    expect(text()).toMatch(/^What tuning changesAverage\+\d+ fps/);
  });
});
