// The motherboard's page as a person uses it: its heat and BIOS, every slot with what's in it and what its link runs at, its
// fans and volts, and what still fits. On a board Rig knows, on one it only knows the size of, and on a laptop.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FactTable, PC, UnitFacts } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import { z370 } from "../../core/test/fixtures/units/motherboard";
import { jasonDrives } from "../../core/test/fixtures/units/ssd";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) => new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");
const { railWords } = await import("../src/pages/board/BoardSheet");

beforeEach(() => {
  localStorage.clear(); location.hash = "";
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** A demo PC with other facts or readings. */
async function open(pc = "atlas", { units, more }: { units?: (own: UnitFacts[]) => UnitFacts[]; more?: (pc: PC) => Partial<PC> } = {}) {
  localStorage.setItem("rig.pc", `demo-${pc}`);
  const client = new DemoClient({ optane: true }), machines = client.machines.bind(client), watch = client.watch.bind(client);
  const change = (p: PC): PC => { const own = { ...p, ...(units && { units: units(p.units ?? []) }) }; return { ...own, ...more?.(own) }; };
  client.machines = async () => (await machines()).map(change);
  client.watch = (id, fn) => watch(id, (p) => fn(change(p)));
  location.hash = `pc/${pc === "pebble" || pc === "comet" ? "board" : "motherboard"}`;
  render(<RigApp client={client} />);
  await waitFor(() => expect(document.querySelector(".part-page h1")).toBeTruthy(), { timeout: 5000 });
}
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const card = (name: string) => screen.getByRole("region", { name });
/** A table's rows as they read across. */
const across = (name: string) => within(screen.getByRole("table", { name })).getAllByRole("row").slice(1).map((r) => [...r.children].map((c) => text(c)).join(" | "));
const slots = () => across("Slots and ports");
const figures = () => [...document.querySelectorAll(".lv-figs dl > div")].map((d) => `${text(d.querySelector("dt"))}: ${text(d.querySelector("dd"))}`);
const fits = () => [...card("What still fits").querySelectorAll(".ps-row")].map((r) => [...r.children].map((c) => text(c)).join(" | "));
const line = () => text(document.querySelector(".part-status"));
const withBoard = (change: (f: UnitFacts["facts"]) => UnitFacts["facts"]) => (own: UnitFacts[]) => own.map((u) => (u.part === "motherboard" ? { ...u, facts: change(u.facts) } : u));
const NONE = { why: "unsupported" as const };

describe("a board Rig knows", { timeout: 20_000 }, () => {
  it("leads with its heat and BIOS, then every slot with its link against what the slot can do", async () => {
    await open();
    expect(figures().map((f) => f.replace(/\d+°C/, "°C"))).toEqual([expect.stringMatching(/^Chipset: °C/), "Board: °C", expect.stringMatching(/^Power stages \(VRM\): °C/), "BIOS: 7D75v1HMar 12, 2026"]);
    expect(document.querySelector(".lv-flat .ps-card h2")!.textContent).toBe("Slots and ports");
    expect(slots()).toEqual(expect.arrayContaining(["PCI_E1 | RTX 4070 SUPER | x16 1.1, at rest | x16 4.0 | Processor", "M2_1 | 990 PRO 2 TB C:On 2 of 4 lanes | x2 4.0 | x4 4.0 | Processor", "M2_3 | Free |  | x4 4.0 | Chipset", "SATA | BarraCuda 4 TB D: | 6 Gb/s | –none | Chipset"]));
    expect(line()).toContain("990 PRO 2 TB runs on 2 of 4 lanes");
  });
  it("opens a link in full from its slot and from the line under the name, with the free slot that would do better", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "See it" }));
    const sheet = await screen.findByRole("dialog", { name: "990 PRO 2 TB" });
    expect(text(sheet)).toMatch(/On 2 of 4 lanes.*M2_2 is free, and runs at x4 4\.0.*Link nowx2 4\.0.*Slot at mostx4 4\.0/);
    cleanup();
    await open();
    fireEvent.click(screen.getByRole("button", { name: "PCI_E1" }));
    expect(await screen.findByRole("dialog", { name: "RTX 4070 SUPER" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show on the board" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Slots" }).getAttribute("aria-selected")).toBe("true"));
  });
  it("holds each of the power supply's rails and the coin cell against what they're allowed", async () => {
    await open();
    expect(across("Volts")).toEqual(expect.arrayContaining(["+12 V | 12.10 | 11.4 to 12.6", "CMOS battery | 3.10 | 2.8 or more"]));
  });
  it("says what still fits only from the slots' own record", async () => {
    await open();
    expect(fits().map((f) => f.split(" | ").slice(0, 2).join(" "))).toEqual(["M.2 SSD 2 free", "SATA drive 3 free", "Memory 2 free", "Graphics card Swap", "Wi-Fi or sound card 2 free", "USB device 3 free"]);
    expect(fits()[0]).toBe("M.2 SSD | 2 free | M2_2. x4 4.0, 7.9 GB/s. Also free: M2_3");
    expect(fits()[4]).toContain("With something in both, M2_3 and PCI_E2 each run at x2.");
    // Nothing on the board's record says that a part switches nothing off, so nothing here does.
    expect(text(card("What still fits"))).not.toMatch(/switch(es)? off/i);
  });
});

const jason = { units: (own: UnitFacts[]) => [z370, ...jasonDrives, ...own.filter((u) => u.part !== "motherboard" && u.part !== "ssd")] };

describe("a board of which only the size is known", { timeout: 20_000 }, () => {
  it("lists what Windows places, says what it can't, and points at the manual for the rest", async () => {
    await open("forge", jason);
    expect(slots()).toEqual(expect.arrayContaining([expect.stringMatching(/^PCI_E1 \| RTX 3070 \|.*x16 3\.0 \| Processor$/), "PCI_E2 | Free |  | x1 3.0 | Not known"]));
    expect(fits()[0]).toBe("M.2 SSD | Not known");
    expect(screen.getByRole("button", { name: "Look in the manual" })).toBeTruthy();
  });
});

describe("what isn't there", { timeout: 20_000 }, () => {
  it("lists only what's built in where nothing says how the board is wired", async () => {
    await open("atlas", { units: withBoard((f) => ({ ...f, "motherboard.slots": NONE, "motherboard.direct": NONE })) });
    expect(slots().map((s) => s.split(" | ")[0])).toEqual(expect.arrayContaining(["Memory", "USB", "Built in"]));
    expect(slots().some((s) => /^(PCI|M2)/.test(s))).toBe(false);
  });
  it("leads with the BIOS on a board that reads no heat or volts", async () => {
    await open("atlas", { more: (p) => ({ readings: p.readings!.filter((r) => r.part !== "motherboard") }) });
    expect(figures()).toEqual(["BIOS: 7D75v1HMar 12, 2026"]);
    expect(screen.queryByRole("region", { name: "Volts" })).toBeNull();
  });
  it("offers a laptop with everything built in nothing to add", async () => {
    await open("pebble");
    expect(slots()[0]).toMatch(/^Memory \| Built in \|/);
    expect(screen.queryByRole("region", { name: "What still fits" })).toBeNull();
  });
  it("says a USB drive on a slow link in the head and in its row, and what to try", async () => {
    await open("atlas", { units: withBoard((f) => {
      const t = f["motherboard.usbPorts"] as FactTable, bad: FactTable["rows"][number] = [1, 9, "USB 3", "Backup Plus", "3.0", "480 Mbit/s", "5 Gbit/s", "500 mA", "Seagate", "0BC2:AB24", null];
      return { ...f, "motherboard.slots": NONE, "motherboard.usbPorts": { ...t, rows: [...t.rows, bad] } };
    }) });
    expect(line()).toContain("Backup Plus runs at USB 2 speed");
    expect(slots().find((n) => n.startsWith("USB"))).toBe("USB | 3 of 6 in useBackup Plus runs at USB 2 speed | 480 Mbit/s | 5 Gbit/s | Not known");
    fireEvent.click(screen.getByRole("button", { name: "See it" }));
    expect(text(await screen.findByRole("dialog", { name: "USB" }))).toMatch(/Try another cable, then another port\..*Could run at5 Gbit\/s/);
  });
  it("warns of a rail outside ATX's 5% and a flat coin cell, but never of a reading no PC would run with", () => {
    expect(railWords("motherboard.volt.12", 12.1)).toBeNull();
    expect(railWords("motherboard.volt.12", 11.2)).toBe("Under 11.4 V");
    expect(railWords("motherboard.volt.5", 5.4)).toBe("Over 5.25 V");
    expect(railWords("motherboard.volt.12", 1.02)).toBeNull();
    expect(railWords("motherboard.volt.battery", 2.6)).toBe("Low, needs a new CR2032");
    expect(railWords("motherboard.volt.battery", 0)).toBeNull();
  });
});

describe("the fans on its headers", { timeout: 20_000 }, () => {
  it("lists each with its speed, and one that stands still as not spinning", async () => {
    await open("atlas", { more: (p) => ({ readings: p.readings!.map((r) => (r.type === "fan" && r.name === "Fan #2" ? { ...r, value: 0 } : r)) }) });
    expect(across("Fan headers").slice(0, 2)).toEqual([expect.stringMatching(/^Fan #1 \| \d+ rpm/), expect.stringMatching(/^Fan #2 \| Not spinning/)]);
  });
});
