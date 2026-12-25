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
const line = () => document.querySelector(".part-status > p")!.textContent;
const figures = () => [...document.querySelectorAll(".lv-figs dl > div")].map((d) => `${d.querySelector("dt")!.textContent}: ${d.querySelector("dd")!.textContent}`);
const card = (name: string) => screen.getByRole("region", { name });
const value = (name: string, row: string) => within(card(name)).getByText(row).closest(".ps-row")!.querySelector("dd")!.textContent;
const cells = (row: RegExp) => within(within(screen.getByRole("table", { name: "Clocks, MHz" })).getByRole("row", { name: row })).getAllByRole("cell").map((c) => c.textContent);

describe("what it leads with", { timeout: 20_000 }, () => {
  it("is its temperature, then each reading against the card's own limit or rating", async () => {
    await open(rtx3070, [...GAME, r("temperature", "GPU Hot Spot", 83), r("data", "GPU Memory Used", 6.7)]);
    expect(figures()).toEqual(["Temperature: 70°C83°C hot spot", "GPU clock: 1890MHz1725 MHz rated boost", "Load: 98%", "Power: 216.4Wof 220 W limit", "Memory used: 6.7GBof 8 GB", "Fan: 1,860rpm55% of full speed"]);
  });
  it("puts GPU-Z's first page right under them, with the clocks now beside the ones it came with", async () => {
    await open(rtx3070, [...GAME, r("clock", "GPU Memory Clock", 1750)]);
    expect([...document.querySelectorAll(".lv-flat .ps-card h2")].slice(0, 4).map((h) => h.textContent)).toEqual(["Chip", "Memory", "Clocks", "Link and driver"]);
    expect([value("Chip", "GPU"), value("Chip", "Compute units"), value("Memory", "Bus width"), value("Link and driver", "Resizable BAR"), value("Link and driver", "Driver"), value("Link and driver", "VBIOS version")]).toEqual(["GA104 rev. A1", "46 of 48 on GA104", "256 bit", "Off", "621.47", "94.04.3A.40.6A"]);
    expect([cells(/^Default/), cells(/^Now/)]).toEqual([["1500", "1725", "1750"], ["–none", "1890", "1750"]]);
  });
  it("says it's resting, then what holds it back in a game, and moves no figure for it", async () => {
    const pc = await open();
    const names = () => figures().map((f) => f.split(":")[0]), was = names();
    expect(line()).toBe("Resting");
    pc.send(GAME);
    expect(line()).toBe("Power limited, 216 of 220 W");
    expect(names()).toEqual(was);
    pc.send(GAME.map((x) => (x.name === "PerfCap Reason" ? r("state", x.name, 2, "Temperature limit") : x)));
    expect(line()).toBe("Heat limited, 70°C");
    expect(document.querySelector(".lv-figs dd.is-look")!.textContent).toMatch(/^70/);
  });
  it("shows the last readings as the last ones once they stop", async () => {
    await open(rtx3070, GAME, () => ({ online: false }));
    expect(screen.getByRole("region", { name: "At the last reading" })).toBeTruthy();
    expect(document.querySelector(".lv-flat.is-last")).toBeTruthy();
  });
  it("leaves out what a card doesn't read, instead of a dash", async () => {
    await open(rx6700xt, [r("load", "GPU Core", 40)]);
    expect(figures()).toEqual(["Load: 40%"]);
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

describe("its last five minutes", { timeout: 20_000 }, () => {
  it("reads every line at the moment picked, with the arrow keys too", async () => {
    // The demo's own sensors, which it kept five minutes of.
    await open(rtx3070, null);
    fireEvent.click(screen.getByRole("tab", { name: "Sensors" }));
    const at = await screen.findByRole("slider", { name: "Moment" }), words = () => at.getAttribute("aria-valuetext")!;
    expect(words()).toMatch(/^Now, .*GPU clock .* MHz, Power .* W, Heat .*°C/);
    fireEvent.keyDown(at, { key: "ArrowLeft" });
    expect(words()).toMatch(/^0:\d\d ago, /);
    fireEvent.keyDown(at, { key: "End" });
    expect(words()).toMatch(/^Now, /);
  });
  it("isn't there where Rig kept no readings, as on the website", async () => {
    vi.spyOn(DemoClient.prototype, "traces").mockReturnValue(null as never);
    await open();
    fireEvent.click(screen.getByRole("tab", { name: "Sensors" }));
    await screen.findByRole("region", { name: "Sensors" });
    expect(screen.queryByRole("slider")).toBeNull();
  });
});
