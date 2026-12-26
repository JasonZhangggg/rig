// The motherboard's facts, Storage's drives and About this Windows, as someone reads them: on the demo PCs, and with what
// Jason's helper sends for his drives. The board's slots have their own tests (board-page.test.tsx).
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { fieldsOf, healthRecord, sheetOf, type FactTable, type UnitFacts } from "@rig/core";
import { jasonDrives } from "../../core/test/fixtures/units/ssd";
import { windows11 } from "../../core/test/fixtures/units/windows";
import { drawnFacts } from "./facts-drawn";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { HealthRecord } = await import("../src/pages/drives/HealthRecord");

beforeEach(() => { location.hash = ""; localStorage.clear(); });
afterEach(cleanup);

const text = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("the health record", () => {
  it("lists every counter of the MX500 with its marks and what it means, and marks none of it", () => {
    const r = healthRecord(jasonDrives[0]);
    render(<HealthRecord record={"rows" in r ? r : { kind: "sata", rows: [] }} />);
    expect(screen.getAllByRole("row")).toHaveLength(14);
    expect(text(screen.getByRole("row", { name: /Life left/ }))).toBe("CALife left45% used55551Its mark counts down from 100 as the flash wears.");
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

/** The facts of a unit's groups that aren't deep that can't be reached from its page. */
function missing(unit: UnitFacts, skip: string[] = []) {
  const drawn = drawnFacts();
  return sheetOf(unit).groups.filter((g) => !g.deep).flatMap((g) => g.rows).map((r) => r.id).filter((id) => !drawn.has(id) && !skip.includes(id));
}

describe("the motherboard's page", { timeout: 30000 }, () => {
  it("opens on Specs, and reaches every fact the board has", async () => {
    open("pc/motherboard");
    await screen.findByRole("region", { name: "Slots and ports" });
    // The card's link rests and wakes all day: the graphics card's page marks it.
    expect(missing((await new DemoClientUnits().of("motherboard"))[0], ["motherboard.gpuLink"])).toEqual([]);
    expect(screen.getByRole("tab", { name: "Specs" }).getAttribute("aria-selected")).toBe("true");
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

const drives = async () => within(await screen.findByRole("table", { name: "Drives" })).getAllByRole("button");

describe("Storage", { timeout: 30000 }, () => {
  it("shows all of the drive Windows starts from, and all of another once it's picked", async () => {
    open("pc/ssd");
    const list = await drives();
    const units = await new DemoClientUnits().of("ssd");
    expect(list.map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    expect(missing(units.find((u) => u.id === "0")!)).toEqual([]);
    const sofar = () => text(screen.getByRole("region", { name: "Its life so far" }));
    expect(sofar()).toMatch(/Switched on3,120 hours, 612 starts.*Lost power31 times.*Data14\.2 TB written.*Wear2% used, 100% spare left/);
    fireEvent.click(list[1]);
    // On a hard disk its bad sectors lead, and there's no year it runs out.
    await waitFor(() => expect(sofar()).toMatch(/countersBad sectors0 waiting/));
    expect(text(screen.getByRole("region", { name: "How long it'll last" }))).toContain("Writing doesn't wear a hard disk");
    expect(missing(units.find((u) => u.id === "1")!)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: /^All \d+ counters/ }));
    expect(screen.getByRole("row", { name: /Head parks/ })).toBeTruthy();
  });
  it("opens the health table on the counter pressed, and shows its raw bytes on a press", async () => {
    open("pc/ssd");
    await drives();
    fireEvent.click(screen.getByRole("button", { name: "3,120 hours. Hours powered on" }));
    expect(screen.getByRole("row", { name: /Hours powered on/ }).className).toBe("is-at");
    fireEvent.click(screen.getByRole("button", { name: "Raw values" }));
    expect(text(screen.getByRole("row", { name: /Hours powered on/ }))).toContain("00000000000C30");
  });
  it("says what a slow link runs at against what it could, with the slot among its facts", async () => {
    open("pc/ssd");
    await drives();
    expect(text(screen.getByRole("list", { name: "Worth a look" }))).toBe("Runs at x2 4.0 of x4 4.0");
    const card = screen.getByRole("heading", { name: "Interface" }).closest("section")!;
    expect(text(card)).toMatch(/SlotM2_1Slot at mostx4 4\.0, 7\.9 GB\/sLanes fromProcessor/);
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
    expect(document.querySelector('.tale [data-fact="ssd.spare"]')!.className).toBe("is-bad");
    fireEvent.click(screen.getByRole("button", { name: /^All \d+ counters/ }));
    const row = screen.getByRole("row", { name: /Spare space left/ });
    expect(row.className).toBe("is-bad");
    expect(text(row)).toContain("past the drive's own limit");
  });
  it("still shows what an older helper gives: the drive's space, wear and figures", async () => {
    open("pc/ssd", clientWith(() => undefined));
    await drives();
    expect(text(screen.getByRole("table", { name: "Drives" }))).toContain("726 GB of");
    expect(document.querySelector(".drv")!.textContent).toMatch(/Written so far14\.2 TB/);
    expect(screen.queryByRole("searchbox", { name: /^Find any/ })).toBeNull();
  });
});

describe("About this Windows", { timeout: 30000 }, () => {
  it("is a tile in Windows settings, and draws every fact about Windows but its deep lists", async () => {
    open("windows", clientWith((own) => [...own.filter((u) => u.part !== "windows"), windows11]));
    fireEvent.click(await screen.findByRole("button", { name: /^About this Windows/ }));
    await screen.findByRole("region", { name: "This Windows" });
    expect(missing(windows11)).toEqual([]);
    expect(text(document.querySelector('[data-fact="windows.vbs"]'))).toMatch(/^Core isolation \(VBS\)Running/);
    fireEvent.click(screen.getByRole("button", { name: /^Timers/ }));
    expect((await screen.findByRole("dialog")).textContent).toContain("Main timer");
  });
});
