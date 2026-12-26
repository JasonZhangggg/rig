// The graphics card's page as a person uses it: what it does now against its limits, then GPU-Z's own first page of facts, and
// its last five minutes on one clock.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PC, Reading, UnitFacts } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import { rtx3070 as facts, rx6700xt } from "../../core/test/fixtures/units/gpu";
import { rtx3070 as apis } from "../../core/test/fixtures/units/gpuApis";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) => new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");
const rtx3070: UnitFacts = { ...facts, facts: { ...apis.facts, ...facts.facts } };

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const r = (type: Reading["type"], name: string, value: number, text?: string): Reading => ({ id: `${type} ${name}`, part: "gpu", type, name, value, min: value, max: value, ...(text ? { text } : {}) });
const REST = [r("temperature", "GPU Core", 32.2), r("load", "GPU Core", 3), r("clock", "GPU Core", 210), r("power", "GPU Package", 22.7), r("fan", "GPU Fan 1", 1204), r("control", "GPU Fan 1", 30), r("state", "PerfCap Reason", 16, "Idle")];
const GAME = [r("temperature", "GPU Core", 70.4), r("load", "GPU Core", 98), r("clock", "GPU Core", 1890), r("power", "GPU Package", 216.4), r("fan", "GPU Fan 1", 1860), r("control", "GPU Fan 1", 55), r("state", "PerfCap Reason", 1, "Power limit")];

/** Atlas with this card and these readings, and a way to send it more. */
async function open(unit = rtx3070, readings: Reading[] | null = REST, more: (pc: PC) => Partial<PC> = () => ({})) {
  localStorage.setItem("rig.pc", "demo-atlas");
  const client = new DemoClient(), machines = client.machines.bind(client), watch = client.watch.bind(client);
  let now = readings ?? [], send = () => {};
  const change = (pc: PC): PC => ({ ...pc, units: [unit, ...(pc.units ?? []).filter((u) => u.part !== "gpu")], ...(readings && { readings: [...(pc.readings ?? []).filter((x) => x.part !== "gpu"), ...now] }), ...more(pc) });
  client.machines = async () => (await machines()).map(change);
  client.watch = (id, fn) => watch(id, (pc) => { send = () => fn(change(pc)); send(); });
  location.hash = "pc/gpu";
  render(<RigApp client={client} />);
  await waitFor(() => expect(document.querySelector(".ps-card")).toBeTruthy(), { timeout: 5000 });
  return { send: (next: Reading[]) => act(() => { now = next; send(); }) };
}
const figures = () => [...document.querySelectorAll(".lv-figs dl > div")].map((d) => `${d.querySelector("dt")!.textContent}: ${d.querySelector("dd")!.textContent}`);
const card = (name: string) => screen.getByRole("region", { name });
const value = (name: string, row: string) => within(card(name)).getByText(row).closest(".ps-row")!.querySelector("dd")!.textContent;
const cells = (row: RegExp) => within(within(screen.getByRole("table", { name: "Clocks, MHz" })).getByRole("row", { name: row })).getAllByRole("cell").map((c) => c.textContent);

describe("what it leads with", { timeout: 20_000 }, () => {
  it("is what the card is and which limit holds it now, with no live figure", async () => {
    await open(rtx3070, [...GAME, r("temperature", "GPU Hot Spot", 83), r("data", "GPU Memory Used", 6.7)]);
    expect(figures()).toEqual(["Memory: 8 GB8,192 MB", "Shaders: 5,888", "Boost clock: 1725 MHz", "Power limit: 220 Wholds it back now", "Memory bus: 256 bit"]);
    expect(document.querySelector(".part-body")!.textContent).not.toMatch(/70°C|83°C hot|1890|216|1,860/);
    expect(document.querySelector(".part-status > p")).toBeNull();
  });
  it("strikes the boost it came with through beside the one it's set to", async () => {
    await open({ ...rtx3070, facts: { ...rtx3070.facts, "gpu.clock.boost": 1830 } }, REST);
    expect(figures()[2]).toMatch(/^Boost clock: stock 1725, now\s+1830 MHzoverclocked$/);
    expect(document.querySelector(".lv-figs s")!.textContent).toContain("1725");
  });
  it("puts GPU-Z's first page right under them, with the clocks it's set to beside the ones it came with", async () => {
    await open(rtx3070, [...GAME, r("clock", "GPU Memory Clock", 1750)]);
    expect([...document.querySelectorAll(".lv-flat .ps-card h2")].slice(0, 3).map((h) => h.textContent)).toEqual(["Chip", "Memory", "Clocks"]);
    expect([value("Chip", "GPU"), value("Chip", "Compute units"), value("Link and driver", "Resizable BAR"), value("Link and driver", "Driver"), value("Link and driver", "VBIOS version")]).toEqual(["GA104 rev. A1", "46 of 48 on GA104", "Off", "621.47", "94.04.3A.40.6A"]);
    expect(cells(/^Default/)).toEqual(["1500", "1725", "1750"]);
    expect(screen.queryByRole("row", { name: /^Now/ })).toBeNull();
  });
  it("leaves out what nothing says of a card, instead of a dash or a guess", async () => {
    await open(rx6700xt, [r("load", "GPU Core", 40)]);
    expect(figures().join()).not.toMatch(/undefined|NaN|–/);
    expect(document.querySelector(".lv-flat")!.textContent).not.toMatch(/undefined|NaN/);
  });
  it("says what isn't reported once, at the very end", async () => {
    await open();
    const all = screen.getAllByRole("button", { name: /^Not reported \(\d+\)$/ });
    expect(all).toHaveLength(1);
    expect(all[0].compareDocumentPosition(screen.getByRole("button", { name: /^OpenGL/ })) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });
});

describe("Resizable BAR", { timeout: 20_000 }, () => {
  it("is quiet on a PC the card's maker doesn't list, and says the board may not have it", async () => {
    await open(rtx3070, REST, (pc) => ({ parts: { ...pc.parts, cpu: { ...pc.parts!.cpu, name: "Intel Core i7-9700" }, motherboard: { ...pc.parts!.motherboard, name: "MSI Z370 PC PRO (MS-7B49)" } } }));
    expect(screen.getByText("Your board may not have it")).toBeTruthy();
    expect(within(card("Link and driver")).getByText("Resizable BAR").closest(".ps-row")!.className).not.toContain("is-look");
    fireEvent.click(screen.getByRole("button", { name: "See the steps" }));
    expect((await screen.findByRole("dialog", { name: "Resizable BAR" })).textContent).toContain("If your BIOS has it");
  });
});
