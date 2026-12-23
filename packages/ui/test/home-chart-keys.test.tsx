// Home's charts answer the keyboard, a finger and a click: each chart is one Tab stop, the arrow keys step through its
// marks, a tap pins the card, and Enter or a click goes where the mark leads.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { KIND_ORDER } = await import("../src/pages/overview/layout");

// jsdom has no PointerEvent, so a pointer would carry no type; a mouse event with a pointer type stands in.
if (!("PointerEvent" in window)) {
  class PointerEvent extends MouseEvent {
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerType = init.pointerType ?? "mouse"; }
  }
  Object.assign(window, { PointerEvent });
}

type Shown = { kind: string; style?: string; opts?: Record<string, unknown> };
function home(shown: Shown) {
  localStorage.setItem("rig.dashboard.v1:demo", JSON.stringify({
    v: 1,
    widgets: [shown, ...KIND_ORDER.filter((k) => k !== shown.kind).map((kind) => ({ kind, hidden: true }))].map((w) => ({ id: w.kind, size: "l", hidden: false, ...w })),
  }));
  render(<RigApp client={new DemoClient()} />);
}

const card = () => document.querySelector(".tip")?.textContent ?? null;
const tile = (kind: string) => document.querySelector<HTMLElement>(`[data-kind="${kind}"]`)!;
/** The tile once Home has drawn it. */
const findTile = (kind: string) => waitFor(() => { expect(tile(kind)).not.toBeNull(); return tile(kind); });
const TABBABLE = "[tabindex]:not([tabindex='-1']), button:not([disabled]), a[href], input, select, textarea";
const key = (el: Element, k: string) => fireEvent.keyDown(el, { key: k });

/** Each Home chart, and how a person would find it: its tile, and the one element in it the keyboard stops on. */
const charts: { name: string; shown: Shown; find: () => Promise<HTMLElement> }[] = [
  { name: "When you played", shown: { kind: "evenings" }, find: () => screen.findByRole("list", { name: "What ran each day" }) },
  { name: "When you played as clocks", shown: { kind: "evenings", style: "clock" }, find: () => screen.findByRole("list", { name: "What ran each day" }) },
  { name: "Evenings", shown: { kind: "evenings", opts: { hours: "evening" } }, find: () => screen.findByRole("list", { name: "What ran each evening" }) },
  { name: "Evenings as clocks", shown: { kind: "evenings", style: "clock", opts: { hours: "evening" } }, find: () => screen.findByRole("list", { name: "What ran each evening" }) },
  // Dashboards saved before the widget had its two styles hold "rows", "pills" or "thin": each draws the calendar.
  { name: "Evenings saved as pills", shown: { kind: "evenings", style: "pills" }, find: () => screen.findByRole("list", { name: "What ran each day" }) },
  { name: "Evenings saved as thin bars", shown: { kind: "evenings", style: "thin" }, find: () => screen.findByRole("list", { name: "What ran each day" }) },
  { name: "Temperatures, range rows", shown: { kind: "temps", style: "rows" }, find: async () => within(await findTile("temps")).findByRole("img") },
  { name: "Temperatures, pills", shown: { kind: "temps", style: "caps" }, find: async () => within(await findTile("temps")).findByRole("img") },
  { name: "Temperatures, big numbers", shown: { kind: "temps", style: "big" }, find: async () => within(await findTile("temps")).findByRole("img") },
  { name: "Fans, bars", shown: { kind: "fans", style: "bars" }, find: () => screen.findByRole("img", { name: /^Fastest fan every six hours/ }) },
  { name: "Fans, dots", shown: { kind: "fans", style: "dots" }, find: () => screen.findByRole("img", { name: /^Fastest fan every six hours/ }) },
  { name: "Storage", shown: { kind: "storage", style: "bar" }, find: () => screen.findByRole("img", { name: /% used across all drives, .* free$/ }) },
  { name: "Day by day", shown: { kind: "week" }, find: () => screen.findByRole("list", { name: "Each day" }) },
  { name: "Last hour", shown: { kind: "trend" }, find: async () => within(await findTile("trend")).findByRole("img") },
];

describe("Home's charts and the keyboard", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it.each(charts)("$name is one Tab stop, and the arrow keys step through what it shows", async ({ shown, find }) => {
    home(shown);
    const chart = await find();
    const stops = [...tile(shown.kind).querySelectorAll(TABBABLE)];
    expect(stops).toContain(chart);
    expect(chart.querySelectorAll(TABBABLE)).toHaveLength(0);
    fireEvent.focus(chart);
    key(chart, "Home");
    const first = card();
    expect(first).toBeTruthy();
    key(chart, "End");
    expect(card()).toBeTruthy();
    expect(card()).not.toBe(first);
    key(chart, "Escape");
    expect(card()).toBeNull();
  });

  it.each(["rows", "pills", "thin", undefined])("draws a dashboard saved with the play widget as %s as the calendar", async (style) => {
    home({ kind: "evenings", ...(style ? { style } : {}) });
    const chart = await screen.findByRole("list", { name: "What ran each day" });
    expect(chart.querySelectorAll(".ev-day")).toHaveLength(7);
    expect(chart.querySelector(".evd-dial")).toBeNull();
  });

  it.each(["calendar", "clock"])("titles a sitting's card with its day, and gives its hours in words, %s", async (style) => {
    home({ kind: "evenings", style });
    const chart = await screen.findByRole("list", { name: "What ran each day" });
    key(chart, "ArrowRight");
    expect(card()).toMatch(/^(Today|[A-Z][a-z]+day)[^,]+, \d{1,2}(:\d{2})?\s[AP]M to \d{1,2}(:\d{2})?\s[AP]M/);
  });

  it("titles a fan slice's card with its day and its six hours", async () => {
    home({ kind: "fans", style: "bars" });
    const chart = await screen.findByRole("img", { name: /^Fastest fan every six hours/ });
    key(chart, "ArrowRight");
    expect(card()).toMatch(/^[A-Z][a-z]+day, (12\sAM|6\sAM|12\sPM|6\sPM) to (6\sAM|12\sPM|6\sPM|12\sAM)Fastest fan/);
  });

  it("marks the part's limit on the range rows, which the note names", async () => {
    home({ kind: "temps", style: "rows" });
    const chart = await within(await findTile("temps")).findByRole("img");
    expect(tile("temps").textContent).toMatch(/limit 90°/);
    expect(chart.textContent).toContain("Limit 90°");
  });

  it("reads a part's track when the keyboard reaches its row, not only under the pointer", async () => {
    home({ kind: "pc", style: "parts" });
    await screen.findAllByText(/ran hot this week/);
    const row = screen.getByRole("button", { name: /^Graphics card/ });
    row.focus();
    await waitFor(() => expect(card()).toMatch(/^Graphics cardNow\d+°Usual\d+–\d+°Highest this week\d+°/));
    row.blur();
    await waitFor(() => expect(card()).toBeNull());
  });
});

describe("Enter and a click on Home's charts", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  /** Logs, on the Day view of the day it opened on. */
  async function onLogsDay(heading: string) {
    await waitFor(() => expect(location.hash).toBe("#logs"));
    const spans = await screen.findByRole("group", { name: "How far back" });
    expect(within(spans).getByRole("button", { name: "Day" }).getAttribute("aria-pressed")).toBe("true");
    await screen.findByRole("heading", { name: heading });
  }

  it("opens Logs on that day from a day of temperatures", async () => {
    home({ kind: "temps", style: "rows" });
    const chart = await within(await findTile("temps")).findByRole("img");
    key(chart, "End");
    expect(card()).toMatch(/^Today/);
    key(chart, "Enter");
    await onLogsDay("Today");
  });

  it("opens Logs on an earlier day, not the newest, from a day of temperatures", async () => {
    home({ kind: "temps", style: "rows" });
    const chart = await within(await findTile("temps")).findByRole("img");
    key(chart, "Home");
    const day = card()!.match(/^[A-Z][a-z]+day/)![0];
    key(chart, "Enter");
    await waitFor(() => expect(location.hash).toBe("#logs"));
    expect((await screen.findByRole("heading", { name: new RegExp(`^${day}`) })).textContent).not.toMatch(/^Today/);
  });

  it("opens Logs on that day from Day by day, with a click as with Enter", async () => {
    home({ kind: "week" });
    const chart = await screen.findByRole("list", { name: "Each day" });
    fireEvent.click(within(chart).getAllByRole("listitem").at(-1)!);
    await onLogsDay("Today");
  });

  it.each(["calendar", "clock"])("opens a game's page from a day it was played, %s", async (style) => {
    home({ kind: "evenings", style });
    const chart = await screen.findByRole("list", { name: "What ran each day" });
    key(chart, "ArrowRight");
    for (let k = 0; k < 40 && !card()!.includes("Cyberpunk 2077"); k++) key(chart, "ArrowRight");
    key(chart, "Enter");
    await waitFor(() => expect(location.hash).toBe("#games/cyberpunk-2077"));
  });

  it("opens a game's page from a click on a sitting's block", async () => {
    home({ kind: "evenings" });
    const chart = await screen.findByRole("list", { name: "What ran each day" });
    const block = [...chart.querySelectorAll(".ev-s")].find((s) => s.querySelector(".ev-line.name")?.textContent === "Cyberpunk 2077")!;
    fireEvent.pointerEnter(block, { pointerType: "mouse" });
    expect(card()).toMatch(/Cyberpunk 2077/);
    fireEvent.click(block);
    await waitFor(() => expect(location.hash).toBe("#games/cyberpunk-2077"));
  });

  it("opens a game's page from a click on a sitting's arc", async () => {
    home({ kind: "evenings", style: "clock" });
    const chart = await screen.findByRole("list", { name: "What ran each day" });
    const dial = [...chart.querySelectorAll(".evd-dial")].find((d) => d.querySelector(".evd-face > .sr-only")?.textContent!.startsWith("Cyberpunk 2077"))!;
    const arc = dial.querySelector(".evd-sit")!;
    fireEvent.pointerEnter(arc, { pointerType: "mouse" });
    expect(card()).toMatch(/Cyberpunk 2077/);
    fireEvent.click(arc);
    await waitFor(() => expect(location.hash).toBe("#games/cyberpunk-2077"));
  });

  it("opens Logs on the last hour from Last hour", async () => {
    home({ kind: "trend" });
    const chart = within(await findTile("trend")).getByRole("img");
    key(chart, "End");
    key(chart, "Enter");
    await waitFor(() => expect(location.hash).toBe("#logs"));
    const spans = await screen.findByRole("group", { name: "How far back" });
    expect(within(spans).getByRole("button", { name: "Hour" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("pins a fan slice's card on a tap, and goes to that day's fans on a second tap", async () => {
    home({ kind: "fans", style: "bars" });
    const chart = await screen.findByRole("img", { name: /^Fastest fan every six hours/ });
    const slice = chart.children[chart.children.length - 1];
    const tap = () => {
      fireEvent.pointerEnter(slice, { pointerType: "touch" });
      fireEvent.pointerDown(slice, { pointerType: "touch" });
      fireEvent.pointerLeave(slice, { pointerType: "touch" });
      fireEvent.click(slice);
    };
    tap();
    expect(card()).toMatch(/^[A-Z][a-z]+day, /);
    expect(location.hash).toBe("");
    tap();
    await onLogsDay("Today");
  });
});
