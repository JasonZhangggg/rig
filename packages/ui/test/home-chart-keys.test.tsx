// Home's charts answer the keyboard: each chart is one Tab stop, and the arrow keys step through its marks.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { KIND_ORDER } = await import("../src/pages/overview/layout");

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
  { name: "Evenings, pills", shown: { kind: "evenings", style: "pills" }, find: () => screen.findByRole("list", { name: "What ran each evening" }) },
  { name: "Evenings, bars", shown: { kind: "evenings", style: "thin" }, find: () => screen.findByRole("list", { name: "What ran each evening" }) },
  { name: "Temperatures, range rows", shown: { kind: "temps", style: "rows" }, find: async () => within(await findTile("temps")).findByRole("img") },
  { name: "Temperatures, pills", shown: { kind: "temps", style: "caps" }, find: async () => within(await findTile("temps")).findByRole("img") },
  { name: "Temperatures, big numbers", shown: { kind: "temps", style: "big" }, find: async () => within(await findTile("temps")).findByRole("img") },
  { name: "Fans, bars", shown: { kind: "fans", style: "bars" }, find: () => screen.findByRole("img", { name: /^Fastest fan every six hours/ }) },
  { name: "Fans, dots", shown: { kind: "fans", style: "dots" }, find: () => screen.findByRole("img", { name: /^Fastest fan every six hours/ }) },
  { name: "Storage", shown: { kind: "storage", style: "bar" }, find: () => screen.findByRole("img", { name: /% used, .* free$/ }) },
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
});
