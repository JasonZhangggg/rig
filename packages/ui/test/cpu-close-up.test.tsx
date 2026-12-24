// The processor's page: its cores as they sit with what each is doing, then everything CPU-Z and HWiNFO show of it.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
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
const card = (name: string) => screen.getByRole("region", { name });
const value = (name: string, row: string) => within(card(name)).getByText(row).closest(".ps-row")!.querySelector("dd")!.textContent;
const cells = (table: string, row: RegExp) => within(within(screen.getByRole("table", { name: table })).getByRole("row", { name: row })).getAllByRole("cell").map((c) => c.textContent);

describe("The processor's page", { timeout: 20000 }, () => {
  it("shows each core with how busy it is, its clock and its own cache, on the L3 they share", async () => {
    await openPart(RigApp, "cpu");
    const map = await screen.findByRole("group", { name: "Cores now" });
    // The demo's Ryzen 7 7800X3D has eight cores, and no temperature of each one's own.
    expect(within(map).getAllByLabelText(/^Core \d: \d+% busy, \d\.\d+ GHz$/)).toHaveLength(8);
    expect(within(map).getByText("96 MB, 64 MB of it V-Cache, shared by every core")).toBeTruthy();
    expect(within(card("Cores and caches")).getByText("8 cores, 16 threads")).toBeTruthy();
  });

  it("gives each core's heat in the unit picked, on a chip that reads it per core", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    localStorage.setItem("rig.tempUnit", "f");
    await openPart(RigApp, "cpu");
    const map = await screen.findByRole("group", { name: "Cores now" });
    expect(within(map).getAllByLabelText(/^(P|E|LP E)-core \d: .*, \d+°F$/)).toHaveLength(16);
  });

  it("shows a Core i7-9700 as CPU-Z does", async () => {
    const page = await openPart(RigApp, "cpu", new WithUnits([i79700]));
    expect(within(await screen.findByRole("group", { name: "Cores now" })).getByText("12 MB, shared by every core")).toBeTruthy();
    expect(within(card("Cores and caches")).getByText("8 cores, 8 threads")).toBeTruthy();
    expect([value("Chip", "Code name"), value("Chip", "CPUID"), value("Chip", "Base power")]).toEqual(["Coffee Lake-S Refresh R0", "000906ED 6 / 9E / D", "65 W"]);
    expect(value("Power and heat limits", "Long limit (PL1)")).toBe("65 W 28 s");
    expect(cells("Clocks, MHz", /^Fastest core/).slice(0, 2)).toEqual(["3,000", "4,700"]);
    expect(["L1 data", "L2", "L3"].map((r) => cells("Caches", new RegExp(`^${r} `)))).toEqual([["8 × 32 KB", "8", "1"], ["8 × 256 KB", "4", "1"], ["12 MB", "12", "8"]]);
    const can = within(card("It can run")).getAllByRole("listitem").map((l) => l.textContent);
    expect(can).toEqual(["SSE4.2", "AVX", "AVX2", "FMA3", "No AVX-512", "No AVX-VNNI", "No AVX10", "No AMX", "AES", "No SHA", "BMI2", "No APX"]);
    expect(page.textContent).not.toMatch(/undefined|NaN/);
  });

  it("gives each kind of core on a mixed processor its own clocks", async () => {
    await openPart(RigApp, "cpu", new WithUnits([i713700k]));
    expect([cells("Clocks, MHz", /^P-cores/).slice(0, 2), cells("Clocks, MHz", /^E-cores/).slice(0, 2)]).toEqual([["3,400", "5,400"], ["2,500", "4,200"]]);
    expect(cells("Caches", /^L2, E/)).toEqual(["2 × 4 MB", "16", "4"]);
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

  it("holds the watts now against the limit it's set to", async () => {
    const now: Reading[] = [{ id: "p", part: "cpu", name: "CPU Package", type: "power", value: 48.2 }];
    await openPart(RigApp, "cpu", new WithUnits([i79700], now));
    expect(screen.getByRole("img", { name: "48.2 W now, with a short limit of 130 W" })).toBeTruthy();
  });

  // The guard: a fact the helper reads can't go missing between its table and the page.
  it("has every fact on the page or behind a door, on every kind of processor", async () => {
    for (const u of [i79700, i713700k, r5600x, r7950x3d, ...(["atlas", "pebble", "comet", "forge"] as const).flatMap(cpuUnits)]) {
      const page = await openPart(RigApp, "cpu", new WithUnits([u]));
      page.querySelectorAll<HTMLButtonElement>(".ps-more").forEach((b) => fireEvent.click(b));
      expect([u.name, notOnPage([u], page)]).toEqual([u.name, []]);
      expect([u.name, deepGroups(u).filter((g) => !doorsOn(page).includes(g))]).toEqual([u.name, []]);
      cleanup();
    }
  }, 60000);

  it("still draws the cores while the helper's answers are on their way", async () => {
    const page = await openPart(RigApp, "cpu", new StillReading());
    expect(within(await screen.findByRole("group", { name: "Cores now" })).getAllByLabelText(/^Core \d: /)).toHaveLength(8);
    // What's published for the name is there at once, and nothing is called missing yet.
    expect(value("Chip", "Code name")).toMatch(/^Raphael/);
    expect(page.textContent).not.toMatch(/undefined|NaN|doesn't report/);
  });
});
