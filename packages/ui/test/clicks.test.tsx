// Every press docs/clicks.md names on a part's page and on My PC: the left one opens or picks, the right one lists what can be done.
// Performance's Apps has its own (clicks-apps.test.tsx).
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { closeMenu } from "../src/components/Menu";

vi.mock("../src/scene", () => ({ createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) => new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }) }));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");

let copied = "";
beforeEach(() => { location.hash = ""; localStorage.clear(); copied = ""; window.scrollTo = () => {}; vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText: async (t: string) => { copied = t; } } })); });
afterEach(() => { cleanup(); act(() => closeMenu()); vi.unstubAllGlobals(); });

const at = (hash: string) => { location.hash = hash; render(<RigApp client={new DemoClient()} />); };
const right = (el: Element) => { fireEvent.contextMenu(el, { button: 2, clientX: 10, clientY: 10 }); return [...screen.getByRole("menu").querySelectorAll("[role^=menuitem]")].map((i) => i.textContent!); };
const choose = (name: string | RegExp) => fireEvent.click(screen.getByRole("menuitem", { name }));

describe("a part on Performance", { timeout: 40000 }, () => {
  it("draws the figure that's pressed, and says it once: not again in the sensors under it", async () => {
    at("performance/cpu");
    const figs = await screen.findByRole("region", { name: "Now" }, { timeout: 25000 });
    fireEvent.click(await within(figs).findByRole("button", { name: "Power" }, { timeout: 10000 }));
    await screen.findByRole("region", { name: "Power, last 5 minutes" });
    const sensors = screen.getByRole("region", { name: "Sensors" });
    expect(within(sensors).queryByRole("button", { name: /^(Package power|Package temperature|Total load)$/ })).toBeNull();
    expect(right(within(figs).getByRole("button", { name: "Usage" }))).toEqual(["Draw it in the chart", "See it over the day", "What it means", "Copy"]);
    choose("Copy");
    expect(copied).toMatch(/^Usage: \d+ %$/);
    right(within(figs).getByRole("button", { name: "Usage" }));
    choose("What it means");
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("keeps the moment a chart is pressed at, until it's pressed again or Esc", async () => {
    at("performance/ram");
    const plot = await screen.findByRole("slider", { name: "In use at a moment" }, { timeout: 25000 }), chart = plot.closest("section")!;
    plot.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => "" });
    fireEvent.click(plot, { clientX: 100 });
    fireEvent.pointerLeave(plot);
    expect(chart.querySelector("output")).toBeTruthy();
    expect(right(plot)).toEqual(["DrawIn use", "See it over the day", "Let go of this momentEsc", "Copy this moment", "Copy the numbers"]);
    choose("Copy the numbers");
    expect(copied).toMatch(/^Time\tIn use, GB\n/);
    fireEvent.keyDown(plot, { key: "Escape" });
    expect(chart.querySelector("output")).toBeNull();
  });

  it("opens a sensor from anywhere on its row, and answers a right click", async () => {
    at("performance/cpu");
    const sensors = await screen.findByRole("region", { name: "Sensors" }, { timeout: 25000 }), row = within(sensors).getAllByRole("row").find((r) => r.hasAttribute("data-sensor"))!;
    expect(right(row).slice(0, 3)).toEqual(["Its chart", "See it over the day", "Copy"]);
    choose("Its chart");
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("lists every core once, with all it says, now or at its highest", async () => {
    at("performance/cpu");
    const cores = await screen.findByRole("table", { name: "Every core" }, { timeout: 25000 }), names = within(cores).getAllByRole("rowheader").map((h) => h.textContent);
    expect(new Set(names).size).toBe(names.length);
    const items = right(within(cores).getAllByRole("row")[1]);
    expect(items).toContain("Clock chart");
    act(() => closeMenu());
    const now = cores.textContent;
    fireEvent.click(screen.getByRole("radio", { name: "Highest" }));
    await waitFor(() => expect(screen.getByRole("table", { name: "Every core" }).textContent).not.toBe(now));
  });

  it("goes to a place or its specs from the list at the side", async () => {
    at("performance/cpu");
    const nav = await screen.findByRole("navigation", { name: "Performance" }, { timeout: 25000 });
    expect(right(within(nav).getByRole("link", { name: /^Memory/ }))).toEqual(["Open", "Its specs", "Copy"]);
    choose("Its specs");
    expect(location.hash).toBe("#pc/ram");
  });
});

describe("My PC", { timeout: 40000 }, () => {
  it("says what can be done with a part", async () => {
    at("pc");
    const list = await screen.findByRole("list", { name: "Parts" }, { timeout: 25000 });
    expect(right(within(list).getByRole("button", { name: /^Memory/ }))).toEqual(["Its specs", "Its performance", "Manuals and drivers", "Ask about it", "Search online", "Copy its name"]);
    choose("Its performance");
    expect(location.hash).toBe("#performance/ram");
  });

  it("copies a spec, alone or with its name", async () => {
    at("pc/cpu");
    await screen.findByRole("tab", { name: "Specs", selected: true }, { timeout: 25000 });
    const press = await waitFor(() => { const el = document.querySelector(".ps-press[aria-label^='Copy ']"); expect(el).toBeTruthy(); return el!; }, { timeout: 10000 });
    expect(right(press)).toEqual(["Copy", "Copy with its name", "Search online"]);
    choose("Copy with its name");
    expect(copied).toMatch(/^[A-Z].*: /);
  });
});
