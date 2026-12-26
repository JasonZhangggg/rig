// The memory page: what it runs at against what it was sold as, each slot with its stick, its timings beside each profile,
// and what the sticks say of themselves.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NoValue, UnitFacts } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import { ramUnits } from "../../core/src/demo/units/ram";
import { units as ownUnits } from "../../core/test/fixtures/z370";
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
const slots = () => within(screen.getByRole("table", { name: "Memory slots" })).getAllByRole("row").slice(1).map((r) => [...r.children].map((c) => c.textContent).filter(Boolean).join(" | "));
const figures = () => Object.fromEntries([...document.querySelectorAll(".lv-figs dl > div")].map((d) => [d.querySelector("dt")!.textContent, d.querySelector("dd")!.textContent]));
const card = (name: string) => screen.getByRole("region", { name });
const value = (name: string, row: string) => within(card(name)).getByText(row).closest(".ps-row")!.querySelector("dd")!.textContent;
const change = (units: UnitFacts[], i: number, facts: UnitFacts["facts"]) => units.map((u, k) => (k === i ? { ...u, facts: { ...u.facts, ...facts } } : u));

describe("The memory page", { timeout: 20000 }, () => {
  it("leads with how much there is and its speed against what it was sold as, with every slot under it", async () => {
    const page = await openPart(RigApp, "ram", new WithUnits(jasonRam, [{ id: "d1", part: "ram", name: "DIMM #1", type: "temperature", value: 38.4 }, { id: "u", part: "ram", name: "Memory Used", type: "data", value: 8 }]));
    expect(Object.entries(figures())).toEqual([["Memory", "16 GB2 × 8 GB"], ["Speed", "3000 MT/sits rated speed"], ["Timing", "CL15rated, at 3000 MT/s"], ["Slots filled", "2 of 4"], ["Channels", "248 GB/s at most"]]);
    expect(slots()).toEqual(["A1 | Free", "A2 | 8 GB | Corsair | CMK16GX4M2B3000C15 | 3000 CL15 | 3000", "B1 | Free", expect.stringMatching(/^B2 \| 8 GB \| Corsair \| CMK16GX4M2B3000C15 \| 3000 CL15 \| 3000/)]);
    expect([...page.querySelectorAll(".lv-figs, .ps-card h2")].slice(0, 3).map((e) => (e.matches(".lv-figs") ? "figures" : e.textContent))).toEqual(["figures", "Slots", "Timings"]);
    expect([value("Room for more", "Free slots"), value("Room for more", "Board takes up to")]).toEqual(["A1 and B1", "64 GB"]);
  });

  it("says memory run past its rating is overclocked, what it was sold as and who says so", async () => {
    await openPart(RigApp, "ram", new WithUnits(ownUnits.filter((u) => u.part === "ram")));
    expect(figures().Speed).toMatch(/^stock 2400, now\s+2933 MT\/soverclocked, 1\.22x its rating$/);
    expect(figures().Timing).toBe("CL16rated, at 2400 MT/s");
    expect(within(card("Timings")).getByText("Overclocked. Rated 2400 CL16, by the part number")).toBeTruthy();
    expect(slots()[0]).toBe("Stick 1 | 8 GB | Crucial | BLS8G4D240FSC.16FARG | 2400 CL16 | 2933");
    const cells = (row: RegExp) => within(within(screen.getByRole("table", { name: "Timings" })).getByRole("row", { name: row })).getAllByRole("cell").map((c) => c.textContent);
    expect([cells(/^Speed/), cells(/^CAS/)]).toEqual([["2933", "2400"], ["–none", "16"]]);
  });

  it("says the rated speed is unknown where neither the sticks nor their part number tell", async () => {
    await openPart(RigApp, "ram", new WithUnits(ownUnits.filter((u) => u.part === "ram").map((u) => (u.kind === "stick" ? { ...u, facts: { ...u.facts, "ram.part": "NO-NAME" } } : u))));
    expect(figures().Speed).toBe("2933 MT/srated speed unknown");
    expect(slots()[0]).toContain("Unknown | 2933");
    expect(within(card("Timings")).getByText("Rated speed unknown")).toBeTruthy();
  });

  it("puts what it runs at beside its profiles, and never a listed timing as one it read", async () => {
    await openPart(RigApp, "ram", new WithUnits(jasonRam));
    expect(within(screen.getByRole("row", { name: /^tRCD/ })).getAllByRole("cell").map((c) => c.textContent)).toEqual(["–none", "17", "15"]);
    expect(screen.getByText("The board's own timings can't be read yet")).toBeTruthy();
  });

  it("lists matching sticks once, with a serial number each that shows on a press", async () => {
    const page = await openPart(RigApp, "ram", new WithUnits(jasonRam));
    expect(within(card("More about the sticks")).getByText("A2 and B2 are the same")).toBeTruthy();
    expect(page.textContent).not.toContain("01020304");
    fireEvent.click(within(card("More about the sticks")).getByRole("button", { name: "Show Serial number, A2" }));
    expect(card("More about the sticks").textContent).toContain("01020304");
    expect(card("More about the sticks").textContent).not.toContain("01020305");
  });

  it("puts what unlike sticks differ in by slot, and the rest once", async () => {
    await openPart(RigApp, "ram", new WithUnits(change(jasonRam, 2, { "ram.size": 16384, "ram.part": "CMK32GX4M2B3000C15" })));
    expect(within(card("More about the sticks")).getByText("A2 and B2 are different")).toBeTruthy();
    expect(slots().filter((x) => !x.endsWith("Free")).map((x) => x.split(" | ").slice(0, 6).join(" | "))).toEqual(["A2 | 8 GB | Corsair | CMK16GX4M2B3000C15 | 3000 CL15 | 3000", "B2 | 16 GB | Corsair | CMK32GX4M2B3000C15 | 3000 CL15 | 3000"]);
    expect([card("Everything A2 says"), card("Everything B2 says")]).toHaveLength(2);
  });

  it("warns when the memory runs under its kit's speed", async () => {
    const client = new WithUnits(change(ramUnits("atlas"), 0, { "ram.speed": 4800, "ram.voltage": 1.1, "ram.fast": false, "ram.profile": "Standard speed, DDR5-4800. EXPO 1 is DDR5-6000", "ram.timings": "40-40-40-77" }));
    (client as unknown as DemoPCs).pcs["demo-atlas"].inv.memory.modules.forEach((m) => { m.speedMhz = 4800; });
    await openPart(RigApp, "ram", client);
    expect(figures().Speed).toBe("4800 MT/sEXPO 1 is off");
    // The way to turn it on is under the page's name, once.
    expect(document.querySelector(".part-todo")!.textContent).toMatch(/4800 MT\/s.*See what to do/);
    expect(screen.queryByText("Runs at 4800 MT/s")).toBeNull();
    expect(screen.getByText("Slower than EXPO 1, 6000 MT/s").className).toContain("is-look");
    expect(value("How it's set", "Bandwidth at most")).toMatch(/^[\d.]+ GB\/s 96 with EXPO 1$/);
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

  it("says once what the sensor driver would add, and what the kit was sold as", async () => {
    const no: NoValue = { why: "pawnio" };
    const shut = jasonRam.map((u) => ({ ...u, facts: Object.fromEntries(Object.entries(u.facts).map(([k, v]) => [k, /ram\.(profile|profiles|jedec|jedecMax|fast|timings|cas|chipMaker|made)$/.test(k) ? no : v])) }));
    await openPart(RigApp, "ram", new WithUnits(shut));
    expect(screen.getByText("Sold as 3000 MT/s, CL15")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Not reported \(\d+\)$/ }));
    const why = await screen.findByRole("dialog", { name: "Not reported" });
    // The reason once, over all it's true of.
    expect(within(why).getByText(/sensor driver/).nextElementSibling!.textContent).toMatch(/Profile/);
  });

  it("has a page for memory that's soldered on, with no slots", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    await openPart(RigApp, "ram");
    expect(screen.queryByRole("table", { name: "Memory slots" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Room for more" })).toBeNull();
    expect(figures().Speed).toMatch(/^7467 MT\/s/);
    expect(card("Soldered memory").textContent).toContain("Can't be upgraded");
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
