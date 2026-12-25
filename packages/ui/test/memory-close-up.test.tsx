// The memory page: each slot with its stick, what it runs at beside each profile, and what the sticks say of themselves.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NoValue, UnitFacts } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import { ramUnits } from "../../core/src/demo/units/ram";
import { jasonRam } from "../../core/test/fixtures/units/ram";
import { deepGroups, doorsOn, notOnPage, openPart, StillReading, WithUnits } from "./part-units";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");
type DemoPCs = { pcs: Record<string, { inv: { memory: { modules: { speedMhz?: number }[] } } }> };

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const open = (place: string) => fireEvent.click(screen.getByRole("tab", { name: place }));
const slots = () => within(screen.getByRole("group", { name: "Memory slots" })).getAllByRole("button");
const figures = () => Object.fromEntries([...document.querySelectorAll(".lv-figs dl > div")].map((d) => [d.querySelector("dt")!.textContent, d.querySelector("dd")!.textContent]));
const against = () => within(screen.getByRole("group", { name: "Against" })).getAllByRole("button").map((b) => b.textContent);
const card = (name: string) => screen.getByRole("region", { name });
const value = (name: string, row: string) => within(card(name)).getByText(row).closest(".ps-row")!.querySelector("dd")!.textContent;
const change = (units: UnitFacts[], i: number, facts: UnitFacts["facts"]) => units.map((u, k) => (k === i ? { ...u, facts: { ...u.facts, ...facts } } : u));

describe("The memory page", { timeout: 20000 }, () => {
  it("says how much, how fast and over how many channels, with each slot under it", async () => {
    await openPart(RigApp, "ram", new WithUnits(jasonRam, [{ id: "d1", part: "ram", name: "DIMM #1", type: "temperature", value: 38.4 }, { id: "u", part: "ram", name: "Memory Used", type: "data", value: 8 }]));
    expect(figures()).toEqual({ Memory: "16GB2 × 8 GB", Speed: "DDR4-3000Likely XMP 1", "Real wait": "10.0nsCL 15, as XMP 1 lists", Channels: "248 GB/s at most", "In use": "8.0GB50%" });
    expect(slots().map((b) => b.getAttribute("aria-label"))).toEqual(["A1, free", "A2, 8 GB Corsair, 38°C", "B1, free", "B2, 8 GB Corsair"]);
    // Half in use, so half of each stick's chips are lit.
    expect(slots().map((b) => b.querySelectorAll(".mem-chip.is-lit").length)).toEqual([0, 4, 0, 4]);
    // A stick leads to the sticks, a free slot to what's free.
    fireEvent.click(slots()[1]);
    expect(card("Sticks").textContent).toContain("CMK16GX4M2B3000C15");
    fireEvent.click(slots()[0]);
    expect([value("Room for more", "Free slots"), value("Room for more", "Board takes up to")]).toEqual(["A1 and B1", "64 GB"]);
  });

  it("puts what it runs at beside its profiles, and never a listed timing as one it read", async () => {
    await openPart(RigApp, "ram", new WithUnits(jasonRam));
    expect(within(screen.getByRole("row", { name: /^tRCD/ })).getAllByRole("cell").map((c) => c.textContent)).toEqual(["–none", "17", "15"]);
    expect(screen.getByText("The board's own timings can't be read yet")).toBeTruthy();
    expect(screen.getByText(/^Now, as XMP 1 lists it: 32\.7 ns to the first data\..* Without XMP, DDR4-2133: 42\.2 ns/)).toBeTruthy();
    expect(screen.getByText("9.5 ns slower, 29% less data")).toBeTruthy();
  });

  it("sets a read against the unused profile first, then this kit's own next settings, with where to try them", async () => {
    // Forge's board can set timings.
    localStorage.setItem("rig.pc", "demo-forge");
    await openPart(RigApp, "ram", new DemoClient({ optane: true }));
    await waitFor(() => expect(against()).toEqual(["Without XMP", "Tighter", "Tighter still", "3200 MT/s"]));
    expect(screen.queryByRole("button", { name: "How to try it" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tighter" }));
    expect(screen.getByText("1.3 ns quicker")).toBeTruthy();
    expect(screen.getByText(/Tighter, 15-16-16-35: 31\.3 ns to the first data/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "How to try it" })).toBeTruthy();
    // With the row open already only the first wait counts, and that one's the same.
    fireEvent.click(screen.getByRole("button", { name: "Row open already" }));
    expect(screen.getByText("Same wait")).toBeTruthy();
  });

  it("lists matching sticks once, with a serial number each that shows on a press", async () => {
    const page = await openPart(RigApp, "ram", new WithUnits(jasonRam));
    open("The sticks");
    expect(within(card("Sticks")).getByText("A2 and B2 are the same")).toBeTruthy();
    expect(within(card("Sticks")).getAllByText("CMK16GX4M2B3000C15")).toHaveLength(1);
    expect(page.textContent).not.toContain("01020304");
    fireEvent.click(within(card("Sticks")).getByRole("button", { name: "Show Serial number, A2" }));
    expect(card("Sticks").textContent).toContain("01020304");
    expect(card("Sticks").textContent).not.toContain("01020305");
  });

  it("puts what unlike sticks differ in by slot, and the rest once", async () => {
    await openPart(RigApp, "ram", new WithUnits(change(jasonRam, 2, { "ram.size": 16384, "ram.part": "CMK32GX4M2B3000C15" })));
    open("The sticks");
    expect(within(card("Sticks")).getByText("A2 and B2 are different")).toBeTruthy();
    const rows = within(screen.getByRole("table", { name: "Sticks" })).getAllByRole("row").slice(1).map((r) => r.textContent);
    expect(rows).toEqual(["A2CMK16GX4M2B3000C158 GB", "B2CMK32GX4M2B3000C1516 GB"]);
    expect(within(card("Sticks")).getAllByText("Corsair")).toHaveLength(1);
    expect([card("Everything A2 says"), card("Everything B2 says")]).toHaveLength(2);
  });

  it("warns when the memory runs under its kit's speed, and shows what its profile would save", async () => {
    const client = new WithUnits(change(ramUnits("atlas"), 0, { "ram.speed": 4800, "ram.voltage": 1.1, "ram.fast": false, "ram.profile": "Standard speed, DDR5-4800. EXPO 1 is DDR5-6000", "ram.timings": "40-40-40-77" }));
    (client as unknown as DemoPCs).pcs["demo-atlas"].inv.memory.modules.forEach((m) => { m.speedMhz = 4800; });
    await openPart(RigApp, "ram", client);
    expect(figures().Speed).toBe("DDR5-4800EXPO 1 is off");
    // The way to turn it on is under the page's name, once.
    expect(document.querySelector(".part-todo")!.textContent).toMatch(/4800 MT\/s.*See what to do/);
    expect(screen.queryByText("Runs at 4800 MT/s")).toBeNull();
    expect(screen.getByText("Slower than EXPO 1, 6000 MT/s").className).toContain("is-look");
    expect(screen.getByText(/^Now, as JEDEC lists it: 50\.0 ns/)).toBeTruthy();
    expect(against()[0]).toBe("EXPO 1");
    expect(screen.getByText("14.7 ns quicker, 25% more data")).toBeTruthy();
    expect(value("Right now", "Bandwidth at most")).toMatch(/^[\d.]+ GB\/s 96 with EXPO 1$/);
  });

  it("says a lone stick leaves a channel empty, with the way to what to do", async () => {
    const client = new WithUnits(change(jasonRam.slice(0, 2), 0, { "ram.sticks": "1 × 8 GB", "ram.slots": "1 of 4", "ram.total": 8192, "ram.channels": "Single channel (1 × 64-bit)" }));
    const atlas = (client as unknown as DemoPCs).pcs["demo-atlas"].inv.memory;
    atlas.modules = atlas.modules.slice(0, 1);
    await openPart(RigApp, "ram", client);
    expect(figures().Channels).toMatch(/^1/);
    fireEvent.click(await screen.findByRole("button", { name: "See what to do: One stick, one channel" }));
    expect(await screen.findByRole("tab", { name: "Slots", selected: true })).toBeTruthy();
  });

  it("says once what the sensor driver would add, and draws no read without a profile", async () => {
    const no: NoValue = { why: "pawnio" };
    const shut = jasonRam.map((u) => ({ ...u, facts: Object.fromEntries(Object.entries(u.facts).map(([k, v]) => [k, /ram\.(profile|profiles|jedec|jedecMax|fast|timings|cas|chipMaker|made)$/.test(k) ? no : v])) }));
    await openPart(RigApp, "ram", new WithUnits(shut));
    expect(screen.getByText("Sold as 3000 MT/s, CL15")).toBeTruthy();
    expect(screen.queryByRole("slider")).toBeNull();
    expect(Object.keys(figures())).not.toContain("Real wait");
    fireEvent.click(screen.getByRole("button", { name: /^Not reported \(\d+\)$/ }));
    const why = await screen.findByRole("dialog", { name: "Not reported" });
    // The reason once, over all it's true of.
    expect(within(why).getByText(/sensor driver/).nextElementSibling!.textContent).toMatch(/Profile/);
  });

  it("has a page for memory that's soldered on, with no slots and no read", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    await openPart(RigApp, "ram");
    expect(screen.queryByRole("group", { name: "Memory slots" })).toBeNull();
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.queryByRole("tab", { name: "Room for more" })).toBeNull();
    expect(value("Right now", "Speed now")).toBe("7467 MT/s");
    open("Chips");
    expect(card("Soldered memory").textContent).toContain("Can't be upgraded");
  });

  it("keeps the memory test on a tab of its own, where links to it land", async () => {
    await openPart(RigApp, "ram", new DemoClient());
    fireEvent.click(screen.getByRole("tab", { name: "Test" }));
    expect(await screen.findByRole("button", { name: "Test memory…" })).toBeTruthy();
  });

  it("holds each row's place while the helper's answers are on their way", async () => {
    const page = await openPart(RigApp, "ram", new StillReading());
    open("Room for more");
    expect(within(card("Room for more")).getByText("Board takes up to")).toBeTruthy();
    expect(page.querySelectorAll(".ps-row .ph").length).toBeGreaterThan(10);
    expect(page.textContent).not.toMatch(/undefined|NaN/);
  });

  // The guard: a fact the helper reads can't go missing between its table and the page.
  it("has every fact on the page or behind a door, on every kind of memory", async () => {
    for (const units of [jasonRam, change(jasonRam, 2, { "ram.size": 16384 }), ...(["atlas", "pebble", "comet", "forge"] as const).map(ramUnits)]) {
      const page = await openPart(RigApp, "ram", new WithUnits(units));
      expect(notOnPage(units, page)).toEqual([]);
      expect(units.flatMap(deepGroups).filter((g) => !doorsOn(page).includes(g))).toEqual([]);
      cleanup();
    }
  }, 60000);
});
