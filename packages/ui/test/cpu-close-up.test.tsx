// The processor's page: its clock now over the boost it allows by cores in use, then each core beside its limits, and
// everything CPU-Z and HWiNFO show of it.
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Reading, UnitFacts } from "@rig/core";
import { cpuUnits } from "../../core/src/demo/units/cpu";
import { cpuShape } from "../../core/src/demo/units/cpuShape";
import { demoUnit } from "../../core/src/demo/units/fill";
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
/** The marked column of the boost table: its number of cores, and what stands under it. */
const marked = () => {
  const table = screen.getByRole("table", { name: "Boost by cores in use, GHz" }), at = [...table.querySelectorAll("thead th")].findIndex((h) => h.classList.contains("now"));
  return [...table.querySelectorAll("tr")].map((row) => row.children[at].textContent!.replace(" busy now", ""));
};

describe("The processor's page", { timeout: 20000 }, () => {
  it("leads with the clock now, then the boost it allows with the cores busy now marked", async () => {
    const page = await openPart(RigApp, "cpu", new WithUnits([i79700], working(8)));
    expect(figures()).toEqual(["Clock now: 3.71GHzof 4.7 GHz at most", "Temperature: 62°Cof 100°C limit", "Load: 68%", "Power: 64.2Wof 65 W long limit"]);
    expect(cells("Boost by cores in use, GHz", /^Allowed/)).toEqual(["4.70", "4.60", "4.50", "4.50", "4.30", "4.30", "4.30", "4.30"]);
    expect(marked()).toEqual(["8", "4.30", "3.73", "43x"]);
    const cards = [...page.querySelectorAll(".lv-figs, .ps-card")];
    expect(cards.slice(0, 4).map((c) => c.querySelector("h2")?.textContent ?? "figures")).toEqual(["figures", "Boost by cores in use", "Cores now", "Limits"]);
  });

  it("marks the column of the cores in use, and one at least at rest", async () => {
    await openPart(RigApp, "cpu", new WithUnits([i79700], working(3)));
    expect(marked()).toEqual(["3", "4.50", "3.71", "45x"]);
    cleanup();
    await openPart(RigApp, "cpu", new WithUnits([i79700], working(0)));
    expect(marked()[0]).toBe("1");
  });

  it("holds the busy cores' own clock against what they may reach, not the sleeping ones'", async () => {
    await openPart(RigApp, "cpu", new WithUnits([i79700], [r("clock", "CPU Clock", 1300), ...loads(8, (i) => (i ? 2 : 97)), ...Array.from({ length: 8 }, (_, i) => r("clock", `Core #${i + 1} Clock`, i ? 800 : 4690))]));
    expect(marked()).toEqual(["1", "4.70", "4.69", "47x"]);
  });

  it("takes the most it may reach from this PC's own steps, and calls the maker's figure rated", async () => {
    const at = (turboRatios?: string): UnitFacts => ({ ...i79700, facts: Object.fromEntries(Object.entries({ ...i79700.facts, "cpu.turboRatios": turboRatios }).filter(([, v]) => v !== undefined)) as UnitFacts["facts"] });
    await openPart(RigApp, "cpu", new WithUnits([at("50x with 1 to 8 cores")], working(8)));
    expect(figures()[0]).toBe("Clock now: 3.71GHzof 5 GHz at most");
    cleanup();
    await openPart(RigApp, "cpu", new WithUnits([at()], working(8)));
    expect(figures()[0]).toBe("Clock now: 3.71GHz4.7 GHz rated boost");
  });

  it("marks none, and gives no clock, while nothing is read", async () => {
    await openPart(RigApp, "cpu", new WithUnits([i79700], []));
    const table = screen.getByRole("table", { name: "Boost by cores in use, GHz" });
    expect(table.querySelector(".now")).toBeNull();
    expect(within(table).queryByText("Busy cores now")).toBeNull();
    expect(figures()).toEqual([]);
  });

  it("lists every core with its clock, load and heat, and holds the watts and heat now against their limits", async () => {
    await openPart(RigApp, "cpu", new WithUnits([i79700], working(2)));
    expect(cells("Cores now", /^Core 1 /)).toEqual(["3.70", "90%", "55"]);
    expect(within(screen.getByRole("table", { name: "Cores now" })).getAllByRole("row")).toHaveLength(9);
    expect([/^Long/, /^Short/, /^Heat/].map((n) => cells("Limits", n))).toEqual([["64.2 W", "65 W"], ["64.2 W", "130 W"], ["62°C", "100°C"]]);
    expect(line("Limits", /^Long/).textContent).toContain("Long (PL1), 28 s");
  });

  it("gives each core's heat in the unit picked, and its watts where they're read", async () => {
    localStorage.setItem("rig.tempUnit", "f");
    await openPart(RigApp, "cpu", new WithUnits([r7950x3d], [...loads(16, () => 50), r("temperature", "Core #1", 50), r("power", "Core #1 (SMU)", 7.25)]));
    expect(within(screen.getByRole("table", { name: "Cores now, 1 of 2" })).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["", "Load", "°F", "W"]);
    expect(cells("Cores now, 1 of 2", /^Core 1 /)).toEqual(["50%", "122", "7.3"]);
  });

  it("gives AMD's base, boost and clock now by kind, and says once why there's no table by cores", async () => {
    await openPart(RigApp, "cpu");
    expect(figures()[0]).toMatch(/^Clock now: \d\.\d\dGHz[\d.]+ GHz rated boost$/);
    const [n, base, boost, now] = cells("Boost by kind of core, GHz", /^Every core/);
    expect([n, base, boost]).toEqual(["8", "4.20", "5.00"]);
    expect(figures()[0]).toContain(now);
    expect(screen.getAllByText(/AMD's boost isn't a fixed step for each core in use/)).toHaveLength(1);
  });

  it("gives each kind of core on a mixed processor its own clocks, now beside them", async () => {
    await openPart(RigApp, "cpu", new WithUnits([i713700k], Array.from({ length: 16 }, (_, i) => r("clock", i < 8 ? `P-Core #${i + 1}` : `E-Core #${i - 7}`, i < 8 ? 5000 : 3900))));
    expect([cells("Boost by kind of core, GHz", /^P-cores/), cells("Boost by kind of core, GHz", /^E-cores/)]).toEqual([["8", "3.40", "5.40", "5.00"], ["8", "2.50", "4.20", "3.90"]]);
    expect(cells("Caches", /^L2, E/)).toEqual(["2 × 4 MB", "16", "4"]);
  });

  it("fits 96 cores, each still named", async () => {
    const big = demoUnit("cpu", "cpu", "AMD Ryzen Threadripper PRO 7995WX 96-Cores", { "cpu.vendor": "AuthenticAMD", "cpu.cores": 96, "cpu.threads": 192, ...cpuShape(Array.from({ length: 12 }, (_, g) => ({ kind: "Core", cores: 8, smt: 2, l1d: [32, 8], l1i: [32, 8], l2: [1024, 8], l3: { group: g, size: [32768, 16] } })) as Parameters<typeof cpuShape>[0]) }, []) as UnitFacts;
    await openPart(RigApp, "cpu", new WithUnits([big], loads(96, () => 50)));
    expect(within(card("Cores now")).getAllByRole("rowheader").filter((h) => /^Core \d+$/.test(h.textContent!))).toHaveLength(96);
  });

  it("shows a Core i7-9700 as CPU-Z does", async () => {
    const page = await openPart(RigApp, "cpu", new WithUnits([i79700]));
    expect([value("Clocks", "Base clock"), value("Clocks", "Max boost clock")]).toEqual(["3000 MHz looked up", "4700 MHz looked up"]);
    expect(["L1 data", "L2", "L3"].map((x) => cells("Caches", new RegExp(`^${x} `)))).toEqual([["8 × 32 KB", "8", "1"], ["8 × 256 KB", "4", "1"], ["12 MB", "12", "8"]]);
    expect([value("Chip", "Code name"), value("Chip", "CPUID"), value("Chip", "Base power")]).toEqual(["Coffee Lake-S Refresh R0", "000906ED 6 / 9E / D", "65 W looked up"]);
    expect(value("In Windows", "Cores")).toBe("8 8 threads");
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

  it("still lists the cores while the helper's answers are on their way", async () => {
    const page = await openPart(RigApp, "cpu", new StillReading());
    expect(within(screen.getByRole("table", { name: "Cores now" })).getAllByRole("rowheader")).toHaveLength(8);
    // What's published for the name is there at once.
    expect(value("Chip", "Code name")).toMatch(/^Raphael/);
    expect(page.textContent).not.toMatch(/undefined|NaN/);
  });
});
