// The memory page: each slot with its stick, what it runs at beside each profile, and what the sticks say of themselves.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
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
const card = (name: string) => screen.getByRole("region", { name });
const value = (name: string, row: string) => within(card(name)).getByText(row).closest(".ps-row")!.querySelector("dd")!.textContent;
const change = (units: UnitFacts[], i: number, facts: UnitFacts["facts"]) => units.map((u, k) => (k === i ? { ...u, facts: { ...u.facts, ...facts } } : u));

describe("The memory page", { timeout: 20000 }, () => {
  it("shows each slot, what the memory runs at beside its profiles, and what's free", async () => {
    await openPart(RigApp, "ram", new WithUnits(jasonRam, [{ id: "d1", part: "ram", name: "DIMM #1", type: "temperature", value: 38.4 }]));
    expect(within(screen.getByRole("list", { name: "Memory slots" })).getAllByRole("listitem").map((l) => l.textContent!.replace(/ GB.*/, " GB"))).toEqual(["A1 ChannelA-DIMM0Free", "A2 ChannelA-DIMM138°C8 GB", "B1 ChannelB-DIMM0Free", "B2 ChannelB-DIMM18 GB"]);
    expect(screen.getByText("Now matches XMP 1, DDR4-3000, the speed these sticks are sold for.")).toBeTruthy();
    expect(within(screen.getByRole("row", { name: /^tRCD/ })).getAllByRole("cell").map((c) => c.textContent)).toEqual(["–none", "17", "15"]);
    expect([value("Room for more", "Free slots"), value("Room for more", "Board takes up to"), value("Right now", "Bandwidth")]).toEqual(["A1 and B1", "64 GB", "48 GB/s"]);
  });

  it("lists matching sticks once, with a serial number each that shows on a press", async () => {
    const page = await openPart(RigApp, "ram", new WithUnits(jasonRam));
    expect(within(card("Sticks")).getByText("A2 and B2 are the same")).toBeTruthy();
    expect(within(card("Sticks")).getAllByText("CMK16GX4M2B3000C15")).toHaveLength(1);
    expect(page.textContent).not.toContain("01020304");
    fireEvent.click(within(card("Sticks")).getByRole("button", { name: "Show Serial number, A2" }));
    expect(card("Sticks").textContent).toContain("01020304");
    expect(card("Sticks").textContent).not.toContain("01020305");
  });

  it("puts unlike sticks side by side, what differs first", async () => {
    await openPart(RigApp, "ram", new WithUnits(change(jasonRam, 2, { "ram.size": 16384, "ram.part": "CMK32GX4M2B3000C15" })));
    expect(within(card("Sticks")).getByText("A2 and B2 are different")).toBeTruthy();
    const rows = within(screen.getByRole("table", { name: "Sticks" })).getAllByRole("row").slice(1).map((r) => r.textContent);
    expect(rows.slice(0, 2)).toEqual(["Part numberCMK16GX4M2B3000C15CMK32GX4M2B3000C15", "Size8 GB16 GB"]);
    expect([screen.getByRole("heading", { name: "Everything A2 says" }), screen.getByRole("heading", { name: "Everything B2 says" })]).toHaveLength(2);
  });

  it("warns when the memory runs under its kit's speed, and says how to turn its profile on", async () => {
    const client = new WithUnits(change(ramUnits("atlas"), 0, { "ram.speed": 4800, "ram.voltage": 1.1, "ram.fast": false, "ram.profile": "Standard speed, DDR5-4800. EXPO 1 is DDR5-6000" }));
    (client as unknown as DemoPCs).pcs["demo-atlas"].inv.memory.modules.forEach((m) => { m.speedMhz = 4800; });
    await openPart(RigApp, "ram", client);
    expect(screen.getByText(/^Now matches JEDEC, the safe speed it starts at\. (XMP|EXPO) 1 is what you paid for\.$/).className).toContain("is-look");
    expect(screen.getByText("Runs at 4800 MT/s.").closest("li")!.textContent).toMatch(/Turning on EXPO in the BIOS lets it run at full speed\.$/);
    expect(value("Right now", "Bandwidth")).toMatch(/^[\d.]+ GB\/s 96 with (XMP|EXPO) 1$/);
  });

  it("says once what the sensor driver would add, and still what the kit is sold as", async () => {
    const no: NoValue = { why: "pawnio" };
    const shut = jasonRam.map((u) => ({ ...u, facts: Object.fromEntries(Object.entries(u.facts).map(([k, v]) => [k, /ram\.(profile|profiles|jedec|jedecMax|fast|timings|cas|chipMaker|made)$/.test(k) ? no : v])) }));
    await openPart(RigApp, "ram", new WithUnits(shut));
    expect(screen.getByText("By its part number this kit is made for 3000 MT/s, CL15.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Not reported \(\d+\)$/ }));
    const why = await screen.findByRole("dialog", { name: "Not reported" });
    // The reason once, over all it's true of.
    expect(within(why).getByText(/sensor driver/).nextElementSibling!.textContent).toMatch(/Profile/);
  });

  it("has a page for memory that's soldered on, with no slots", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    await openPart(RigApp, "ram");
    expect(screen.queryByRole("list", { name: "Memory slots" })).toBeNull();
    expect(card("Soldered memory").textContent).toContain("Soldered to the board, so it can't be upgraded.");
    expect(value("Right now", "Speed now")).toBe("7467 MT/s");
  });

  it("keeps the memory test on a tab of its own, where links to it land", async () => {
    await openPart(RigApp, "ram", new DemoClient());
    fireEvent.click(screen.getByRole("tab", { name: "Test" }));
    expect(await screen.findByRole("button", { name: "Test memory…" })).toBeTruthy();
  });

  it("holds each row's place while the helper's answers are on their way", async () => {
    const page = await openPart(RigApp, "ram", new StillReading());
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
