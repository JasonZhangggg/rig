// Nothing the parts' tables list may go missing between the helper and the page. This walks every field of every part for
// each demo PC and looks for it where a person would: on the part's Specs page, in one of its places, or in a sheet that
// page opens (facts-drawn.ts). A field drawn with a value shows that value; one without shows why. Drawings mark what they show with data-fact, as rows do.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isTable, sheetOf, unitsOf, type SheetRow, type UnitFacts } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import { rtx3070 as facts } from "../../core/test/fixtures/units/gpu";
import { rtx3070 as apis } from "../../core/test/fixtures/units/gpuApis";
import { drawnFacts, opened } from "./facts-drawn";
import { COMMA_CLOCK } from "../../core/test/commaClock";
import { deviceKinds } from "../src/pages/devices/deviceKinds";
import { sheetPages } from "../src/pages/sheets";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) => new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");

/** Jason's own card, as the helper answers for it. */
const rtx3070: UnitFacts = { ...facts, facts: { ...apis.facts, ...facts.facts } };

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** The demo with other facts for its parts. */
const withUnits = (change: (units: UnitFacts[]) => UnitFacts[]) => {
  const client = new DemoClient(), machines = client.machines.bind(client), watch = client.watch.bind(client);
  client.machines = async () => (await machines()).map((pc) => ({ ...pc, units: change(pc.units ?? []) }));
  client.watch = (id, fn) => watch(id, (pc) => fn({ ...pc, units: change(pc.units ?? []) }));
  return client;
};
/** Forge, the desktop with an older card and an Optane drive, is only in the demo with this. */
const demo = () => new DemoClient({ optane: true });
async function openPart(pc: string, part: string, client = demo()) {
  localStorage.setItem("rig.pc", `demo-${pc}`);
  // Windows is a page of Windows settings, and the devices have theirs under Devices.
  location.hash = part === "windows" ? "windows/about" : part in deviceKinds ? `devices/${part}` : `pc/${part}`;
  render(<RigApp client={client} />);
  await waitFor(() => expect(document.querySelector(part === "windows" ? "h1" : ".part-page h1")).toBeTruthy());
  const tab = screen.queryByRole("tab", { name: "Specs" });
  if (tab) fireEvent.click(tab);
  await waitFor(() => expect(document.querySelector(".ps-card")).toBeTruthy());
}
/** The number a value leads with, which stands with a shorter unit or in a table's own column. */
const lead = (r: SheetRow) => /[\d.,]+/.exec(r.text ?? "")?.[0] ?? "";
/** A counter in the drive's health record: 0 there where the fact says None. */
const counter = (t: string, r: SheetRow) => (r.text === "None" ? /0/.test(t) : t.includes(lead(r)));
/** The same counter as the drive keeps it, in minutes. */
const minutes = (t: string, r: SheetRow) => [...t.matchAll(/Minutes busy([\d,]+)/g)].some((m) => Math.abs(Number(m[1].replace(/,/g, "")) / 60 - parseFloat(lead(r))) < 1);
const sata = (t: string, r: SheetRow) => t.includes(r.text!.replace(/^SATA /, ""));
const ghz = (t: string, r: SheetRow) => t.includes(((r.value as number) / 1000).toFixed(2));
/** The card's link rests and wakes all day: the graphics card's page marks it, and the board's has what its slot can do. What the network moves and how strong it is are live on Performance. */
const READINGS = new Set(["motherboard.gpuLink", "network.received", "network.sent", "network.signal", "network.strength"]);
/** NVMe's and SATA's counters of heat. */
const HEAT = /^(02|C2|BE)$/i;
/** A few facts read better in a picture, a table or a sentence of the page's own. What that has to say, by fact. */
const OTHERWISE: Record<string, (text: string, r: SheetRow) => boolean> = {
  // My PC's figures are in GHz, as a processor is sold.
  "cpu.baseMhz": ghz, "cpu.boostMhz": ghz, "cpu.tdp": (t, r) => t.includes(r.text!.replace(/ W$/, "")),
  // The version it runs at is marked in the table of every version.
  "gpu.bus.now": (t, r) => { const [, v, lanes] = /PCIe (\d\.\d) (x\d+)/.exec(r.text!)!; return t.includes(`${v}, in use`) && t.includes(lanes); },
  "gpu.clock.overclock": (t, r) => /OverclockNone/.test(t) === /^None/.test(r.text!),
  // The page's table says what it can do under the same name.
  "display.hdr": (t, r) => /can't/.test(r.text!) && t.includes("None"),
  // One figure with its limit: "60 Hz of 165", "5.8 of 25.9 Gb/s".
  "display.needs": (t, r) => t.includes(`${lead(r)} of`),
  "display.refreshMax": (t, r) => t.includes(`of ${lead(r)}`),
  "ram.usable": (t, r) => t.includes(`${((r.value as number) / 1024).toFixed(1)} GB`),
  // "Running for 1 day 15 h, since Nov 16, 6:22 PM", where the fact says "2026-11-16 18:22 (1 day 15 h 38 min)".
  "windows.uptime": (t, r) => { const [, day, , ran] = /-0?(\d+) (\S+) \((\d+ \w+ \d+)/.exec(r.text!)!; return t.includes(ran) && t.includes(` ${day}, `); },
  // "No, as most don't": the page says the first word.
  "psu.link": (t, r) => /^No,/.test(r.text!) && t.includes("No"),
  // A drive's own counters less its heat, which is on Performance.
  "ssd.table": (t, r) => isTable(r.value) && r.value.rows.every((row) => HEAT.test(String(row[0])) || t.includes(String(row[0]))),
  "ssd.health": (t, r) => t.includes(/\d+%/.exec(r.text!)?.[0] ?? r.text!),
  "ssd.linkNow": sata, "ssd.linkMax": sata, "ssd.hours": counter, "ssd.busy": minutes, "ssd.warning": counter, "ssd.hot": counter, "ssd.crit": counter,
};

/** A row by its name, or in a run of alike rows: "Fan #2" in "Fan #1 to 4". A name and its number may stand in cells of their own. */
function rowSaid(said: string, called: string): boolean {
  const joined = (s: string) => s.replace(/ (?=[#\d])/g, ""), text = joined(said), name = joined(called);
  const n = /^(.*?)(\d+)$/.exec(name);
  return text.includes(name) || (!!n && [...text.matchAll(/(\d+) to\D*(\d+)/g)].some((m) => text.slice(0, m.index).endsWith(n[1]) && Number(m[1]) <= Number(n[2]) && Number(n[2]) <= Number(m[2])));
}

/** The value as it stands on the page. A unit can be the column's or the line's instead. */
function says(text: string, r: SheetRow): boolean {
  if (r.text === undefined) return text.trim().length > 0;
  if (OTHERWISE[r.id]?.(text, r)) return true;
  if (isTable(r.value)) return r.value.rows.every((row) => rowSaid(text, String(row[0] ?? "")));
  if (r.serial) return text.includes("Show");
  if (Array.isArray(r.value) && r.value.length > 8) return r.value.every((v) => text.includes(v));
  // A yes or no can be a tick or a dash with its name.
  if (typeof r.value === "boolean") return true;
  const bare = r.text.replace(/ (MHz|MT\/s|GB\/s)$/, "");
  const pcie = /^PCIe (\d\.\d) (x\d+)/.exec(r.text);
  return text.includes(r.text) || text.includes(bare) || (!!pcie && text.includes(`${pcie[2]} ${pcie[1]}`));
}

const pcs = await demo().machines();
/** Each demo PC with each part it has facts for. */
const pages = pcs.flatMap((pc) => Object.entries(sheetPages).flatMap(([part, page]) => {
  const units = unitsOf(pc.units, page.sheet).filter((u) => Object.keys(u.facts).length > 0);
  // The board has one name on a desktop and another on a laptop.
  return units.length && (page.sheet !== "motherboard" || pc.parts?.[part]) ? [{ pc: pc.id.replace("demo-", ""), part, page, units }] : [];
}));

describe("every fact of every part is on its page", { timeout: 30_000 }, () => {
  it.each(pages)("$pc: $part", async ({ pc, part, page, units }) => {
    await openPart(pc, part);
    // One that lists its units side by side shows them all; one with a switch, or a list to pick from, is looked at for each.
    const turns = page.turns || part === "ssd";
    for (const u of turns ? units : units.slice(0, 1)) {
      if (turns && units.length > 1) {
        const menu = document.querySelector<HTMLSelectElement>(".ps-units-menu");
        if (menu) fireEvent.change(menu, { target: { value: u.id } });
        else fireEvent.click([...document.querySelectorAll<HTMLElement>("[data-unit]")].find((b) => b.dataset.unit === u.id)!);
      }
      const seen = drawnFacts();
      expect(opened.flatMap((t) => COMMA_CLOCK.exec(t)?.[0] ?? [])).toEqual([]);
      const missing = (turns ? [u] : units).flatMap((x) => sheetOf(x).groups.flatMap((g) => g.rows)).filter((r) => !READINGS.has(r.id) && !says(seen.get(r.id) ?? "", r));
      expect(missing.map((r) => `${u.name}: ${r.id} "${r.text ?? r.say}" drawn as "${(seen.get(r.id) ?? "nothing").trim().slice(0, 80)}"`).join("\n")).toBe("");
    }
  });
});

describe("Jason's RTX 3070", { timeout: 30_000 }, () => {
  /** What his GPU-Z screenshots of 2026-12-24 show, tab by tab, in the words it's written with here. */
  const FIRST_TAB = ["NVIDIA GeForce RTX 3070", "GA104", "rev. A1", "8 nm", "392.5 mm²", "Sep 1, 2020", "17.4 billion", "94.04.3A.40.6A", "10DE 2484 - 10DE 146B", "96", "184", "PCIe 4.0 x16 at 3.0 x16", "5,888", "165.6 GPixel/s", "317.4 GTexel/s",
    "GDDR6", "Samsung", "256 bit", "8,192 MB", "448 GB/s", "621.47", "32.0.16.2147", "DCH", "Nov 28, 2026", "WHQL", "1500", "1725", "1750", "64-bit", "OpenCL", "CUDA", "DirectCompute", "DirectML", "Vulkan", "Ray tracing", "PhysX", "OpenGL", "4.6", "12_2", "Off"];
  const open = () => openPart("atlas", "gpu", withUnits((units) => [rtx3070, ...units.filter((u) => u.part !== "gpu")]));

  it("has every value of GPU-Z's first tab in view, with nothing to press", async () => {
    await open();
    const text = document.querySelector(".part-page")!.textContent!;
    expect(FIRST_TAB.filter((v) => !text.includes(v))).toEqual([]);
  });
  it("says Resizable BAR is off, what's left to do, and what the card opens now", async () => {
    await open();
    const card = screen.getByRole("heading", { name: "Resizable BAR" }).closest("section")!;
    expect(card.textContent).toMatch(/Off.*256 MB at a time.*8 GB.*Turn on Re-Size BAR Support/s);
    fireEvent.click(screen.getByRole("button", { name: "See the steps" }));
    const sheet = await screen.findByRole("dialog", { name: "Resizable BAR" });
    for (const v of ["1 step left", "The card supports it", "Above 4G Decoding is on", "CSM is off", "Windows' drive is GPT", "Windows starts in UEFI mode", "64-bit Windows", "The graphics driver supports it", "16 MB", "256 MB", "32 MB"]) expect(sheet.textContent).toContain(v);
  });
  it("finds a value by its name, with why another is missing, and Escape brings the cards back", async () => {
    await open();
    const box = screen.getByRole("combobox", { name: /^Find any of/ });
    fireEvent.change(box, { target: { value: "vbios" } });
    expect(document.querySelector(".ps-hits")!.textContent).toContain("94.04.3A.40.6A");
    fireEvent.change(box, { target: { value: "zzzz" } });
    expect(document.querySelector(".ps-hits")!.textContent).toMatch(/Nothing called "zzzz"/);
    fireEvent.keyDown(box, { key: "Escape" });
    expect(document.querySelector(".ps-hits")).toBeNull();
    // Picking one goes to its row and marks it.
    fireEvent.change(box, { target: { value: "vbios version" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(document.querySelector('[data-fact="gpu.bios"]')!.classList.contains("is-found")).toBe(true));
  });
  it("copies a row as its name and value, and everything but the serial number", async () => {
    const wrote: string[] = [];
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText: async (t: string) => { wrote.push(t); } } }));
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Copy VBIOS version: 94.04.3A.40.6A" }));
    fireEvent.click(screen.getByRole("button", { name: "Copy all" }));
    await waitFor(() => expect(wrote).toHaveLength(2));
    expect(wrote[0]).toBe("VBIOS version: 94.04.3A.40.6A");
    expect(wrote[1]).toMatch(/ROPs: 96/);
    expect(wrote[1]).not.toContain("0000000000000");
  });
});
