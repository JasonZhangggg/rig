// The processor's page: its cores as they sit with what each is doing, then everything CPU-Z and HWiNFO show of it.
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Reading } from "@rig/core";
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
const plan = () => screen.findByRole("group", { name: "Floor plan" });
const open = (place: string) => fireEvent.click(screen.getByRole("tab", { name: place }));
const card = (name: string) => screen.getByRole("region", { name });
const value = (name: string, row: string) => within(card(name)).getByText(row).closest(".ps-row")!.querySelector("dd")!.textContent;
const cells = (table: string, row: RegExp) => within(within(screen.getByRole("table", { name: table })).getByRole("row", { name: row })).getAllByRole("cell").map((c) => c.textContent);

describe("The processor's page", { timeout: 20000 }, () => {
  it("shows each core with how busy it is and its clock, around the L3 they share", async () => {
    await openPart(RigApp, "cpu");
    const map = await plan();
    // The demo's Ryzen 7 7800X3D has eight cores, and no temperature of each one's own.
    expect(within(map).getAllByRole("button", { name: /^Core \d, \d+% busy, \d\.\d+ GHz$/ })).toHaveLength(8);
    expect(within(map).getByRole("button", { name: /^L3 cache/ }).textContent).toContain("96 MB, 64 MB of it V-Cache");
    // Memory and lanes are on a die of their own there, and the memory says what it runs at, never the processor's own limit.
    expect(within(map).getByText("I/O die")).toBeTruthy();
    expect(within(map).getByRole("button", { name: /^Memory/ }).textContent).toBe("MemoryDDR5-6000");
    expect(document.querySelector(".lv-figs")!.textContent).toMatch(/^Temperature\d+°CFastest core[\d.]+GHzof [\d.]+ at mostLoad\d+%Power[\d.]+W120 W baseCores816 threads$/);
  });

  it("gives each core's heat in the unit picked, on a chip that reads it per core", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    localStorage.setItem("rig.tempUnit", "f");
    await openPart(RigApp, "cpu");
    expect(within(await plan()).getAllByRole("button", { name: /^(P|E|LP E)-core \d, .*, \d+°F$/ })).toHaveLength(16);
  });

  it("puts a core's own readings and caches under the drawing when it's pressed, and stays on it", async () => {
    await openPart(RigApp, "cpu", new WithUnits([i79700]));
    const map = await plan(), eight = within(map).getByRole("button", { name: /^Core 8/ });
    open("Chip");
    fireEvent.click(eight);
    expect(screen.getByRole("tab", { name: "Cores" }).getAttribute("aria-selected")).toBe("true");
    expect(eight.getAttribute("aria-pressed")).toBe("true");
    expect(within(card("Core 8")).getAllByRole("button").map((b) => b.querySelector("span")!.textContent)).toEqual(expect.arrayContaining(["Clock"]));
    expect(card("Core 8's own").textContent).toBe("L1 data32 KBL1 code32 KBL2256 KBThreads1");
    // The rest of the drawing leads to its own place.
    fireEvent.click(within(map).getByRole("button", { name: /^L3 cache/ }));
    expect(screen.getByRole("tab", { name: "Caches and memory" }).getAttribute("aria-selected")).toBe("true");
    expect(eight.getAttribute("aria-pressed")).toBe("false");
  });

  it("is one Tab stop, with the arrow keys from box to box", async () => {
    await openPart(RigApp, "cpu", new WithUnits([i79700]));
    const map = await plan(), stop = () => within(map).getAllByRole("button").filter((b) => b.tabIndex === 0);
    expect(stop()).toHaveLength(1);
    act(() => stop()[0].focus());
    fireEvent.keyDown(stop()[0], { key: "Home" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(document.activeElement!.getAttribute("aria-label")).toMatch(/^Core 2,/);
    expect(stop()).toEqual([document.activeElement]);
  });

  it("shows a Core i7-9700 as CPU-Z does", async () => {
    const page = await openPart(RigApp, "cpu", new WithUnits([i79700]));
    expect(within(await plan()).getByText("12 MB, shared by every core")).toBeTruthy();
    expect(cells("Clocks, MHz", /^Fastest core/).slice(0, 2)).toEqual(["3,000", "4,700"]);
    // The boost each number of cores may have, as bars, and in words for a screen reader.
    expect(card("Boost by cores in use").textContent).toMatch(/47x with 1 core, 46x with 2, .*4\.7.*1.*4\.6.*2.*4\.3.*8$/);
    open("Caches and memory");
    expect(["L1 data", "L2", "L3"].map((r) => cells("Caches", new RegExp(`^${r} `)))).toEqual([["8 × 32 KB", "8", "1"], ["8 × 256 KB", "4", "1"], ["12 MB", "12", "8"]]);
    open("Power and heat");
    expect(value("Limits", "Long limit (PL1)")).toBe("65 W 28 s");
    open("Chip");
    expect([value("Chip", "Code name"), value("Chip", "CPUID"), value("Chip", "Base power")]).toEqual(["Coffee Lake-S Refresh R0", "000906ED 6 / 9E / D", "65 W looked up"]);
    expect(value("In Windows", "Cores")).toBe("8 8 threads");
    const can = within(card("It can run")).getAllByRole("listitem").map((l) => l.textContent);
    expect(can).toEqual(["SSE4.2", "AVX", "AVX2", "FMA3", "No AVX-512", "No AVX-VNNI", "No AVX10", "No AMX", "AES", "No SHA", "BMI2", "No APX"]);
    expect(page.textContent).not.toMatch(/undefined|NaN/);
  });

  it("gives each kind of core on a mixed processor its own clocks", async () => {
    await openPart(RigApp, "cpu", new WithUnits([i713700k]));
    expect([cells("Clocks, MHz", /^P-cores/).slice(0, 2), cells("Clocks, MHz", /^E-cores/).slice(0, 2)]).toEqual([["3,400", "5,400"], ["2,500", "4,200"]]);
    open("Caches and memory");
    expect(cells("Caches", /^L2, E/)).toEqual(["2 × 4 MB", "16", "4"]);
  });

  it("puts a missing Vmin fix on the page, not behind a press", async () => {
    await openPart(RigApp, "cpu", new WithUnits([i914900k("0x129")]));
    open("Chip");
    const row = within(card("Chip")).getByText("Vmin fix").closest(".ps-row")!;
    expect(row.className).toContain("is-look");
    expect(row.textContent).toContain("Missing: update the BIOS");
    cleanup();
    await openPart(RigApp, "cpu", new WithUnits([i914900k("0x12F")]));
    expect(within(card("Chip")).queryByText("Vmin fix")).toBeNull();
  });

  it("holds the watts now against both of its limits, and says no burst it can't work out", async () => {
    const now: Reading[] = [{ id: "p", part: "cpu", name: "CPU Package", type: "power", value: 48.2 }];
    await openPart(RigApp, "cpu", new WithUnits([i79700], now));
    expect(document.querySelector(".bud")!.textContent).toBe("Uses 48.2 W65 W long limit130 W short limit");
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

  it("still draws the cores while the helper's answers are on their way", async () => {
    const page = await openPart(RigApp, "cpu", new StillReading());
    expect(within(await plan()).getAllByRole("button", { name: /^Core \d, / })).toHaveLength(8);
    // What's published for the name is there at once.
    open("Chip");
    expect(value("Chip", "Code name")).toMatch(/^Raphael/);
    expect(page.textContent).not.toMatch(/undefined|NaN/);
  });
});
