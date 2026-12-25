// The pages of a screen, a network adapter and a sound device, opened from Devices, and the battery's, power supply's and
// fans' Specs: every fact the helper answers is on the page, behind a door, or folded with its reason. None goes missing.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sheetOf, type UnitFacts } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import { demoUnits } from "../../core/src/demo/units";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { headOf } = await import("../src/pages/devices/DevicePage");
const { deviceAt, unitSlugs } = await import("../src/pages/devices/deviceKinds");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = 1; });

type Pc = Parameters<typeof demoUnits>[0];
async function open(pc: Pc, hash: string, tab?: string) {
  localStorage.setItem("rig.pc", `demo-${pc}`);
  location.hash = hash;
  render(<RigApp client={new DemoClient()} />);
  if (tab) fireEvent.click(await screen.findByRole("tab", { name: tab }, { timeout: 15000 }));
  await waitFor(() => expect(document.querySelector(".ps-card")).toBeTruthy(), { timeout: 15000 });
}
const unitsOf = (pc: Pc, part: UnitFacts["part"]) => demoUnits(pc).filter((u) => u.part === part);
const drawn = (id: string) => document.querySelector(`#main [data-fact~="${id}"]`);
/** A device's page for each kind the demo PCs differ in, and the parts' Specs tabs. */
const pages: [Pc, UnitFacts["part"], string, string?][] = [
  ["atlas", "display", "devices/screen"], ["pebble", "display", "devices/screen"], ["atlas", "network", "devices/network"], ["pebble", "network", "devices/network"],
  ["atlas", "audio", "devices/sound"], ["pebble", "battery", "pc/battery", "Specs"], ["comet", "battery", "pc/battery", "Specs"], ["atlas", "psu", "pc/psu", "Specs"], ["atlas", "fans", "pc/fans", "Specs"], ["pebble", "fans", "pc/fans", "Specs"],
];

describe("the devices' and small parts' sheets", { timeout: 40000 }, () => {
  it.each(pages)("%s's %s: no fact goes missing between the helper and the page", async (pc, part, hash, tab) => {
    await open(pc, hash, tab);
    for (const g of sheetOf(unitsOf(pc, part)[0]).groups) {
      const has = g.rows.filter((r) => r.value !== undefined), door = document.querySelector<HTMLElement>(`[data-door="${g.id}"]`);
      if (!g.deep || !has.length) { for (const r of g.rows) expect(drawn(r.id), r.id).toBeTruthy(); continue; }
      expect(door, g.id).toBeTruthy();
      fireEvent.click(door!);
      const sheet = await screen.findByRole("dialog", { name: g.title });
      for (const r of g.rows) expect(sheet.querySelector(`[data-fact~="${r.id}"]`), r.id).toBeTruthy();
      fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    }
  });

  it("opens a screen from Devices, says first that it could run faster, and Review fixes it", async () => {
    await open2Devices();
    fireEvent.click(within(await screen.findByRole("region", { name: "Screens" }, { timeout: 15000 })).getByText("LG 27GP850"));
    const link = await screen.findByRole("link", { name: "See all its details" });
    expect(link.getAttribute("href")).toBe("#devices/screen/lg-27gp850");
    location.hash = link.getAttribute("href")!;
    expect(await screen.findByRole("heading", { level: 1, name: "LG 27GP850" })).toBeTruthy();
    expect(screen.getByText("Running at 60 Hz, it can do 165 Hz")).toBeTruthy();
    expect(document.querySelector(".part-lede .lede")!.textContent).toBe("2560 × 1440 at 60 Hz over DisplayPort, in 8-bit color with HDR off.");
    expect(screen.getByText("There's room for 165 Hz on this cable.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /^Apply/ }));
    // The sheet was read before the change; the page says what Windows says now.
    await waitFor(() => expect(screen.getByText("Running at its best refresh rate")).toBeTruthy(), { timeout: 10000 });
    expect(within(screen.getByRole("table", { name: "Now, and the best it can do" })).getAllByText("165 Hz")).toHaveLength(2);
  });

  it("moves between screens over the name, and the address follows", async () => {
    await open("atlas", "devices/screen/lg-27gp850");
    fireEvent.click(within(screen.getByRole("group", { name: "Which screen" })).getByRole("button", { name: "Dell P2422H" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Dell P2422H" })).toBeTruthy();
    expect(location.hash).toBe("#devices/screen/dell-p2422h");
    fireEvent.click(screen.getByRole("button", { name: "All devices" }));
    await waitFor(() => expect(location.hash).toBe("#devices"));
  });

  it("keeps a screen's raw EDID, which has its serial number in it, out of Copy all, and copies it from its own sheet", async () => {
    const wrote: string[] = [], bytes = "00 FF FF FF FF FF FF 00 1E 6D D3 5B";
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText: async (t: string) => { wrote.push(t); } } }));
    await open("atlas", "devices/screen");
    fireEvent.click(screen.getByRole("button", { name: /^Copy all/ }));
    await waitFor(() => expect(wrote).toHaveLength(1));
    expect(wrote[0]).toContain("Resolution: 2560 × 1440");
    expect(wrote[0]).not.toContain(bytes);
    fireEvent.click(document.querySelector<HTMLElement>('[data-door="raw"]')!);
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Raw EDID" })).getByRole("button", { name: /^Copy all/ }));
    await waitFor(() => expect(wrote).toHaveLength(2));
    expect(wrote[1]).toContain(bytes);
    vi.unstubAllGlobals();
  });

  it("keeps a network's name, address and serial numbers behind Show, and out of what's copied", async () => {
    const write = vi.fn(async (_: string) => {});
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText: write } }));
    try {
      await open("pebble", "devices/network");
      expect(screen.getByText("The signal is weak, 34%")).toBeTruthy();
      expect(document.body.textContent).not.toContain("Pebble's home");
      fireEvent.click(screen.getByRole("button", { name: /^Copy all/ }));
      await waitFor(() => expect(write).toHaveBeenCalled());
      expect(write.mock.calls[0][0]).toContain("Channel: 6");
      for (const secret of ["Pebble's home", "F4:C8:8A", "192.168.1.34", "02:00:00"]) expect(write.mock.calls[0][0]).not.toContain(secret);
      fireEvent.click(screen.getByRole("button", { name: "Show Network name" }));
      expect(await screen.findByText("Pebble's home")).toBeTruthy();
    } finally { vi.unstubAllGlobals(); }
  });

  it("finds a value anywhere in a screen's sheet, the modes behind a door included", async () => {
    await open("atlas", "devices/screen");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "gamma" } });
    expect((await screen.findAllByText("2.2")).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "720" } });
    await waitFor(() => expect(document.querySelector(".ps-found")!.textContent).toContain("1280 × 720"));
  });

  it("opens the Devices tab for a device this PC doesn't have a page for", async () => {
    localStorage.setItem("rig.pc", "demo-atlas");
    location.hash = "devices/toaster/one";
    render(<RigApp client={new DemoClient()} />);
    expect(await screen.findByRole("link", { name: "Devices" }, { timeout: 15000 })).toBeTruthy();
    expect(deviceAt("toaster/one")).toBeNull();
  });
});

async function open2Devices() {
  localStorage.setItem("rig.pc", "demo-atlas");
  location.hash = "devices";
  render(<RigApp client={new DemoClient()} />);
}

describe("what a device's page says first", () => {
  const net = (facts: Record<string, string | boolean>, kind = "wired"): UnitFacts => ({ part: "network", id: "n", name: "Nic", kind, facts: Object.fromEntries(Object.entries({ state: true, ...facts }).map(([k, v]) => [`network.${k}`, v])) });
  const says = (u: UnitFacts) => { const { verdict, look } = headOf("network", u); return [verdict, !!look]; };

  it("warns of a cable held under a gigabit or to one way, not of a gigabit router", () => {
    expect(says(net({ speed: "100 Mb/s", speedMax: "2.5 Gb/s" }))).toEqual(["Linked at 100 Mb/s, it can do 2.5 Gb/s", true]);
    expect(says(net({ speed: "1 Gb/s", speedMax: "1 Gb/s", duplex: "No, half duplex" }))).toEqual(["Sending one way at a time (half duplex)", true]);
    expect(says(net({ speed: "1 Gb/s", speedMax: "2.5 Gb/s" }))[1]).toBe(false);
    expect(says(net({ speed: "100 Mb/s", speedMax: "100 Mb/s" }))).toEqual(["Linked at its fastest", false]);
    expect(says(net({ state: false }))).toEqual(["Not connected", false]);
  });

  it("says a screen under its own resolution is, and leaves 60 of 60.5 Hz alone", () => {
    const scr = (f: Record<string, string | number>): UnitFacts => ({ part: "display", id: "s", name: "S", facts: Object.fromEntries(Object.entries(f).map(([k, v]) => [`display.${k}`, v])) });
    expect(headOf("screen", scr({ resolution: "1920 × 1080", native: "3840 × 2160", refresh: 60, refreshMax: 60 })).verdict).toBe("Running at 1920 × 1080, it's made for 3840 × 2160");
    expect(headOf("screen", scr({ resolution: "1920 × 1080", native: "1920 × 1080", refresh: 143.98, refreshMax: 144 })).look).toBe(false);
  });

  it("gives two of the same screen an address each, with nothing of theirs in it", () => {
    const u = (id: string) => ({ part: "display", id, name: "LG 27GP850", facts: {} }) as UnitFacts;
    expect([...unitSlugs([u("DISPLAY\\1"), u("DISPLAY\\2")]).values()]).toEqual(["lg-27gp850", "lg-27gp850-2"]);
  });
});
