// The processor's page: its clock now over the boost it allows by cores in use, then each core beside its limits, and
// everything CPU-Z and HWiNFO show of it.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Reading, UnitFacts } from "@rig/core";
import { cpuUnits } from "../../core/src/demo/units/cpu";
import { i713700k, i79700, i914900k, r5600x, r7950x3d } from "../../core/test/fixtures/units/cpu";
import { deepGroups, doorsOn, notOnPage, openPart, StillReading, WithUnits } from "./part-units";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const card = (name: string) => screen.getByRole("region", { name });
const value = (name: string, row: string) => within(card(name)).getByText(row).closest(".ps-row")!.querySelector("dd")!.textContent;
const line = (table: string | RegExp, row: RegExp) => within(screen.getByRole("table", { name: table })).getByRole("row", { name: row });
const cells = (table: string | RegExp, row: RegExp) => within(line(table, row)).getAllByRole("cell").map((c) => c.textContent);
const figures = () => [...document.querySelectorAll(".lv-figs dl > div")].map((d) => `${d.querySelector("dt")!.textContent}: ${d.querySelector("dd")!.textContent}`);

const r = (type: Reading["type"], name: string, value: number): Reading => ({ id: `${type} ${name}`, part: "cpu", name, type, value });
const loads = (n: number, at: (i: number) => number) => Array.from({ length: n }, (_, i) => r("load", `CPU Core #${i + 1}`, at(i)));
/** An i7-9700 with some of its cores busy, as the helper reads it. */
const working = (busy: number) => [r("clock", "CPU Clock", 3712), r("temperature", "CPU Package", 62), r("load", "CPU Total", 68), r("power", "CPU Package", 64.2), ...loads(8, (i) => (i < busy ? 90 : 4)),
  ...Array.from({ length: 8 }, (_, i) => r("clock", `Core #${i + 1} Clock`, 3700 + i * 10)), ...Array.from({ length: 8 }, (_, i) => r("temperature", `Core #${i + 1}`, 55 + i))];
/** The marked column of the boost table: its number of cores, and what stands under it. A mark is taken once two readings agree. */
const marked = () => {
  const table = screen.getByRole("table", { name: "Boost by cores in use, GHz" }), at = [...table.querySelectorAll("thead th")].findIndex((h) => h.classList.contains("now"));
  return [...table.querySelectorAll("tr")].map((row) => row.children[at].textContent!.replace(/,? busy now/, ""));
};

describe("The processor's page", { timeout: 20000 }, () => {
  it("leads with what it is, then the boost it allows with the cores busy now marked", async () => {
    const page = await openPart(RigApp, "cpu", new WithUnits([i79700], working(8)));
    expect(figures()).toEqual(["Cores: 88 threads", "Base clock: 3.00GHzlooked up", "Boost clock: 4.70GHz1 core busy", "Base power: 65Wlooked up", "Socket: LGA 1151looked up"]);
    expect(cells("Boost by cores in use, GHz", /^Allowed/)).toEqual(["4.70", "4.60", "4.50", "4.50", "4.30", "4.30", "4.30", "4.30"]);
    expect(marked()).toEqual(["8, busy", "4.30", "43x"]);
    const cards = [...page.querySelectorAll(".lv-figs, .ps-card")];
    expect(cards.slice(0, 3).map((c) => c.querySelector("h2")?.textContent ?? "figures")).toEqual(["figures", "Boost by cores in use", "Limits"]);
  });

  it("marks the column of the cores in use, and one at least at rest", async () => {
    await openPart(RigApp, "cpu", new WithUnits([i79700], working(3)));
    expect(marked()).toEqual(["3, busy", "4.50", "45x"]);
    cleanup();
    await openPart(RigApp, "cpu", new WithUnits([i79700], working(0)));
    expect(marked()[0]).toBe("1, busy");
  });

  it("takes the most it may reach from this PC's own steps, and calls the maker's figure rated", async () => {
    const at = (turboRatios?: string): UnitFacts => ({ ...i79700, facts: Object.fromEntries(Object.entries({ ...i79700.facts, "cpu.turboRatios": turboRatios }).filter(([, v]) => v !== undefined)) as UnitFacts["facts"] });
    await openPart(RigApp, "cpu", new WithUnits([at("50x with 1 to 8 cores")], working(8)));
    expect(figures()[2]).toMatch(/^Boost clock: .*5\.00 ?GHz/);
    cleanup();
    await openPart(RigApp, "cpu", new WithUnits([at()], working(8)));
    expect(figures()[2]).toBe("Boost clock: 4.70GHzrated");
  });

  it("marks none while nothing is read", async () => {
    await openPart(RigApp, "cpu", new WithUnits([i79700], []));
    const table = screen.getByRole("table", { name: "Boost by cores in use, GHz" });
    expect(table.querySelector(".now")).toBeNull();
    expect(table.textContent).not.toContain("now");
  });

  it("gives each limit, with what it's held to and for how long, and no reading beside it", async () => {
    await openPart(RigApp, "cpu", new WithUnits([i79700], working(2)));
    expect([/^Long/, /^Short/, /^Heat/].map((n) => cells("Limits", n))).toEqual([["65 W"], ["130 W"], ["100°C"]]);
    expect(line("Limits", /^Long/).textContent).toContain("Long (PL1), 28 s");
    expect(document.querySelector(".part-body")!.textContent).not.toMatch(/64\.2|62°C|3\.71|68%/);
  });

  it("gives AMD's base and boost, and says once why there's no table by cores", async () => {
    await openPart(RigApp, "cpu");
    expect(figures().slice(0, 3)).toEqual(["Cores: 816 threads", "Base clock: 4.20GHzlooked up", "Boost clock: 5.00GHzrated"]);
    // AMD's chips don't say how hot they may get: it's the model's published limit, said as looked up.
    expect(cells("Limits", /^Heat/)).toEqual(["89°C looked up"]);
    // One kind of core: the figures have it all, so there's no table of one line.
    expect(screen.queryByRole("table", { name: "Boost by kind of core, GHz" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Not reported \(\d+\)$/ }));
    await screen.findByRole("dialog", { name: "Not reported" });
    expect(screen.getAllByText(/AMD's boost isn't a fixed step for each core in use/)).toHaveLength(1);
  });

  it("gives each kind of core on a mixed processor its own clocks", async () => {
    await openPart(RigApp, "cpu", new WithUnits([i713700k], Array.from({ length: 16 }, (_, i) => r("clock", i < 8 ? `P-Core #${i + 1}` : `E-Core #${i - 7}`, i < 8 ? 5000 : 3900))));
    expect([cells("Boost by kind of core, GHz", /^P-cores/), cells("Boost by kind of core, GHz", /^E-cores/)]).toEqual([["8", "3.40", "5.40"], ["8", "2.50", "4.20"]]);
    expect(cells("Caches", /^L2, E/)).toEqual(["2 × 4 MB", "16", "4"]);
  });

  it("shows a Core i7-9700 as CPU-Z does", async () => {
    const page = await openPart(RigApp, "cpu", new WithUnits([i79700]));
    expect(value("Clocks", "Multiplier range")).toBe("8x to 47x");
    expect(["L1 data", "L2", "L3"].map((x) => cells("Caches", new RegExp(`^${x} `)))).toEqual([["8 × 32 KB", "8", "1"], ["8 × 256 KB", "4", "1"], ["12 MB", "12", "8"]]);
    expect([value("Chip", "Code name"), value("Chip", "CPUID")]).toEqual(["Coffee Lake-S Refresh R0", "000906ED 6 / 9E / D"]);
    const can = within(card("It can run")).getAllByRole("listitem").map((l) => l.textContent);
    expect(can).toEqual(["SSE4.2", "AVX", "AVX2", "FMA3", "No AVX-512", "No AVX-VNNI", "No AVX10", "No AMX", "AES", "No SHA", "BMI2", "No APX"]);
    expect(page.textContent).not.toMatch(/undefined|NaN/);
  });

  it("puts a missing Vmin fix on the page, not behind a press", async () => {
    await openPart(RigApp, "cpu", new WithUnits([i914900k("0x129")]));
    const row = within(card("Chip")).getByText("Vmin fix").closest(".ps-row")!;
    expect(row.className).toContain("is-look");
    expect(row.textContent).toContain("Missing: update the BIOS");
    cleanup();
    await openPart(RigApp, "cpu", new WithUnits([i914900k("0x12F")]));
    expect(within(card("Chip")).queryByText("Vmin fix")).toBeNull();
  });

  // The guard: a fact the helper reads can't go missing between its table and the page.
  it("has every fact on the page or behind a door, on every kind of processor", async () => {
    for (const u of [i79700, i713700k, r5600x, r7950x3d, ...(["atlas", "pebble", "comet", "forge"] as const).flatMap(cpuUnits)]) {
      const page = await openPart(RigApp, "cpu", new WithUnits([u]));
      expect([u.name, notOnPage([u], page)]).toEqual([u.name, []]);
      expect([u.name, deepGroups(u).filter((g) => !doorsOn(page).includes(g))]).toEqual([u.name, []]);
      cleanup();
    }
  }, 60000);

  it("still says what it is while the helper's answers are on their way", async () => {
    const page = await openPart(RigApp, "cpu", new StillReading());
    // What's published for the name is there at once.
    expect(value("Chip", "Code name")).toMatch(/^Raphael/);
    expect(page.textContent).not.toMatch(/undefined|NaN/);
  });
});
