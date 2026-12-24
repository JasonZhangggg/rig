// The motherboard's Specs page, Storage's drives and About this Windows, as someone reads them: on the demo PCs, and with
// what Jason's helper sends for his (an MSI Z370 board, an RTX 3070, a Seagate, an Optane module and an MX500 at 55%).
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { fieldsOf, healthRecord, laneMap, sheetOf, type FactTable, type UnitFacts } from "@rig/core";
import { z370 } from "../../core/test/fixtures/units/motherboard";
import { jasonDrives } from "../../core/test/fixtures/units/ssd";
import { windows11 } from "../../core/test/fixtures/units/windows";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { LaneMap } = await import("../src/pages/board/LaneMap");
const { HealthRecord } = await import("../src/pages/drives/HealthRecord");

beforeEach(() => { location.hash = ""; localStorage.clear(); });
afterEach(cleanup);

const text = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("the map of the board's lanes", () => {
  it("says what each of Jason's slots holds, how fast it runs, and what Rig can't place", () => {
    render(<LaneMap groups={laneMap({ units: [z370, ...jasonDrives] })!} />);
    expect(screen.getAllByRole("heading", { level: 3 }).map(text)).toEqual(["Straight to the processorLanes of their own", "Through the chipsetAll share the chipset's one link to the processor", "Rig can't tell where these goThe board doesn't say"]);
    expect(screen.getAllByRole("listitem").map(text)).toEqual([
      "PCI_E1RTX 3070x16 3.01.0 at rest", "M.2Seagate FireCuda 520 SSD ZP2000GM30002 C:x4 3.0slot x4 3.0", "M.2INTEL MEMPEK1J016GAHx2 3.0slot x4 3.0",
      "SATACT500MX500SSD1 D:6 Gb/sdrive takes 6 Gb/s", "PCI_E2Freex1 3.0when filled",
    ]);
    // His board and drives are as fast as they go together, so nothing on it is amber.
    expect(document.querySelector(".is-look")).toBeNull();
  });
  it("tells the whole link on hover, and why a card's is slow at the desktop", () => {
    render(<LaneMap groups={laneMap({ units: [z370, ...jasonDrives] })!} />);
    fireEvent.focus(screen.getAllByRole("listitem")[0]);
    expect(text(screen.getByRole("status"))).toBe("RTX 3070Nowx16 1.0It can dox16 4.0Slot can dox16 3.0At most now4.0 GB/sA graphics card slows its link at rest to save power.");
  });
});

describe("the health record", () => {
  it("lists every counter of the MX500 with its marks and what it means, and marks none of it", () => {
    const r = healthRecord(jasonDrives[0]);
    render(<HealthRecord record={"rows" in r ? r : { kind: "sata", rows: [] }} />);
    expect(screen.getAllByRole("row")).toHaveLength(14);
    expect(text(screen.getByRole("row", { name: /Life left/ }))).toBe("CALife left4555551Counts down from 100. The raw number is the percent used.");
    expect(document.querySelector("tr.is-look, tr.is-bad")).toBeNull();
  });
});

type DemoPCs = { view: (id: string) => Record<string, unknown> };
/** Atlas with these units in place of its own, as another helper would send them. */
function clientWith(units: (own: UnitFacts[]) => UnitFacts[] | undefined, o = {}) {
  const client = new DemoClient(o), pcs = client as unknown as DemoPCs, view = pcs.view.bind(client);
  pcs.view = (id) => { const v = view(id); return { ...v, units: units(v.units as UnitFacts[]) }; };
  return client;
}
const open = (hash: string, client = new DemoClient()) => { location.hash = hash; render(<RigApp client={client} />); };

/** Every fact of a unit's groups that aren't deep is on the page by its id, with its value or in the reasons. */
function missing(unit: UnitFacts, skip: string[] = []) {
  const drawn = new Set([...document.querySelectorAll("[data-fact]")].flatMap((e) => (e.getAttribute("data-fact") ?? "").split(" ")));
  return sheetOf(unit).groups.filter((g) => !g.deep).flatMap((g) => g.rows).map((r) => r.id).filter((id) => !drawn.has(id) && !skip.includes(id));
}

describe("the motherboard's page", { timeout: 30000 }, () => {
  it("opens on Specs with the lane map, and draws every fact the board has", async () => {
    open("pc/motherboard");
    await screen.findByRole("heading", { name: "Where everything plugs in" });
    const board = (await new DemoClientUnits().of("motherboard"))[0];
    expect(missing(board)).toEqual([]);
    expect(screen.getByRole("tab", { name: "Specs" }).getAttribute("aria-selected")).toBe("true");
    const slow = document.querySelector(".lm-lane.is-look")!;
    expect(text(slow)).toBe("M2_1Samsung 990 PRO 2 TB C:x2 4.0can do x4 4.0");
    expect(text(screen.getByRole("table", { name: "Heat and volts" }))).toMatch(/VRM MOS.*43°C/);
    expect(text(screen.getByRole("table", { name: "Fan headers" }))).toMatch(/Fan #1.*rpm/);
  });
  it("opens every deep group in its own sheet", async () => {
    open("pc/motherboard");
    for (const g of fieldsOf("motherboard").groups.filter((x) => x.deep)) {
      fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${g.title}`) }));
      const sheet = within(await screen.findByRole("dialog"));
      expect(sheet.getByRole("heading", { name: g.title })).toBeTruthy();
      fireEvent.click(sheet.getByRole("button", { name: "Close" }));
    }
  });
  it("gives each slot's rate in the Slots list, the free ones too", async () => {
    open("pc/motherboard");
    fireEvent.click(await screen.findByRole("tab", { name: "Slots" }));
    fireEvent.click(await screen.findByRole("button", { name: "Expansion slots" }));
    expect([...document.querySelectorAll("#bu-pcie .bu-items li")].map(text)).toEqual(["PCI_E1RTX 4070 SUPERx16 4.0", "PCI_E2Freex4 4.0", "PCI_E3Freex1 3.0"]);
    expect(text(document.querySelector("#bu-m2 .bu-drive"))).toContain("x2 4.0 of x4 4.0");
  });
});

/** The demo's own units, for what a page is held against. */
class DemoClientUnits { async of(part: string) { const v = (new DemoClient() as unknown as DemoPCs).view("demo-atlas"); return (v.units as UnitFacts[]).filter((u) => u.part === part); } }

const drives = async () => within(await screen.findByRole("list", { name: "Drives" })).getAllByRole("button");

describe("Storage", { timeout: 30000 }, () => {
  it("shows all of the drive Windows starts from, and all of another once it's picked", async () => {
    open("pc/ssd");
    const list = await drives();
    const units = await new DemoClientUnits().of("ssd");
    expect(list.map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    expect(missing(units.find((u) => u.id === "0")!)).toEqual([]);
    expect(text(screen.getByRole("list", { name: /^Health of/ }))).toBe("Life left98%100% of spares leftWritten14.2 TBof 1,200 TB coveredPowered on3,120 h612 startsErrors031 sudden power-offs");
    fireEvent.click(list[1]);
    await waitFor(() => expect(screen.getByRole("list", { name: /^Health of/ }).textContent).toMatch(/^Bad spots0/));
    expect(missing(units.find((u) => u.id === "1")!)).toEqual([]);
    expect(screen.getByRole("row", { name: /Head parks/ })).toBeTruthy();
  });
  it("shows a drive's raw bytes on a press", async () => {
    open("pc/ssd");
    await drives();
    fireEvent.click(screen.getByRole("button", { name: "Raw values" }));
    expect(text(screen.getByRole("row", { name: /Hours powered on/ }))).toContain("00000000000C30");
  });
  it("says a link that's slower than both ends in the drive's own card", async () => {
    open("pc/ssd");
    await drives();
    const link = screen.getByRole("list", { name: "The drive's link" });
    expect([...link.querySelectorAll("li")].map(text)).toEqual(["Drivex4 4.07.9 GB/s", "Slotx4 4.07.9 GB/s", "Nowx2 4.03.9 GB/s"]);
    expect(text(link.parentElement!)).toContain("M2_1, straight to the processor. It runs at x2 4.0, though it and its slot can do x4 4.0.");
  });
  it("keeps a drive's space, upkeep and speed test in its sheet, and a link to one drive picks it", async () => {
    open("pc/ssd");
    await drives();
    const { openDetail } = await import("../src/components/DetailSheet");
    openDetail("storage", "drive:1");
    const sheet = within(await screen.findByRole("dialog"));
    expect(sheet.getByText(/free of/)).toBeTruthy();
    fireEvent.click(sheet.getByRole("button", { name: "Close" }));
    await waitFor(async () => expect((await drives()).map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true"]));
  });
  it("marks a counter past the drive's own limit", async () => {
    open("pc/ssd", clientWith((own) => own.map((u) => {
      if (u.part !== "ssd" || u.id !== "0") return u;
      const t = u.facts["ssd.table"] as FactTable;
      return { ...u, facts: { ...u.facts, "ssd.table": { ...t, rows: t.rows.map((r) => (r[0] === "03" ? [r[0], r[1], "4%", r[3]] : r)) } } };
    })));
    await drives();
    const row = screen.getByRole("row", { name: /Spare space left/ });
    expect(row.className).toBe("is-bad");
    expect(text(row)).toContain("past the drive's own limit");
  });
  it("still shows what an older helper gives: the drive's space, wear and figures", async () => {
    open("pc/ssd", clientWith(() => undefined));
    await drives();
    expect(screen.getByRole("region", { name: /^Samsung 990 PRO/ }).textContent).toMatch(/Written so far14\.2 TB/);
    expect(screen.queryByRole("searchbox", { name: /^Find any/ })).toBeNull();
  });
});

describe("About this Windows", { timeout: 30000 }, () => {
  it("is a tile in Windows settings, and draws every fact about Windows but its deep lists", async () => {
    open("windows", clientWith((own) => [...own.filter((u) => u.part !== "windows"), windows11]));
    fireEvent.click(await screen.findByRole("button", { name: /^About this Windows/ }));
    await screen.findByRole("heading", { name: "Start and protection" });
    expect(missing(windows11)).toEqual([]);
    expect(text(document.querySelector('[data-fact="windows.vbs"]'))).toMatch(/^VBSRunning/);
    fireEvent.click(screen.getByRole("button", { name: /^Timers/ }));
    expect((await screen.findByRole("dialog")).textContent).toContain("Main timer");
  });
});
