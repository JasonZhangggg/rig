// The graphics card's page as a person uses it: the card opened up with a place for each kind of fact, what holds it back
// said where it happens, and its last five minutes on one clock.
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
  await waitFor(() => expect(document.querySelector(".gc")).toBeTruthy(), { timeout: 5000 });
  return { send: (next: Reading[]) => act(() => { now = next; send(); }) };
}
const places = () => within(screen.getByRole("tablist", { name: "Places on the card" }));
const says = (name: RegExp) => screen.getByRole("button", { name }).textContent;
const line = () => document.querySelector(".part-status > p")!.textContent;
/** The places a person can see and a screen reader reaches. */
const shown = () => [...document.querySelectorAll<HTMLElement>("[data-place]")].filter((p) => !p.hasAttribute("inert")).map((p) => p.dataset.place);

describe("its places", { timeout: 20_000 }, () => {
  it("shows one place's facts at a time, picked by its word or on the card, and all of them under All", async () => {
    await open();
    expect(places().getAllByRole("tab").map((t) => t.textContent)).toEqual(["Chip", "Memory", "Power", "Fans and heat", "Slot", "Driver and IDs", "All"]);
    expect(shown()).toEqual(["chip"]);
    fireEvent.click(screen.getByRole("button", { name: /^Power/ }));
    expect(shown()).toEqual(["power"]);
    expect(places().getByRole("tab", { name: "Power" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(places().getByRole("tab", { name: "All" }));
    expect(shown()).toHaveLength(6);
  });
  it("opens on the place picked last time", async () => {
    await open();
    fireEvent.click(places().getByRole("tab", { name: "Memory" }));
    cleanup();
    await open();
    expect(shown()).toEqual(["memory"]);
  });
  it("says what isn't reported once, at the very end", async () => {
    await open();
    const all = screen.getAllByRole("button", { name: /^Not reported \(\d+\)$/ });
    expect(all).toHaveLength(1);
    expect(all[0].compareDocumentPosition(screen.getByRole("button", { name: /^OpenGL/ })) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });
});

describe("what it's doing", { timeout: 20_000 }, () => {
  it("says it's resting, then what holds it back in a game, on the part that does it", async () => {
    const pc = await open();
    expect(line()).toBe("Resting");
    expect(screen.queryByText("Holds it back")).toBeNull();
    pc.send(GAME);
    expect(line()).toBe("Power limited, 216 of 220 W");
    expect(screen.getAllByText("Holds it back")).toHaveLength(1);
    expect(says(/^Power/)).toContain("Holds it back");
    pc.send(GAME.map((x) => (x.name === "PerfCap Reason" ? r("state", x.name, 2, "Temperature limit") : x)));
    expect(line()).toBe("Heat limited, 70°C");
    expect(says(/^Fans/)).toContain("Holds it back");
  });
  it("adds and drops no lines beside the card when its values change", async () => {
    const pc = await open(), lines = () => [...document.querySelectorAll(".gc-co")].map((c) => c.children.length);
    const was = lines();
    pc.send(GAME);
    expect(lines()).toEqual(was);
  });
  it("keeps every power mark on its wire: placed in pixels from the first stop to the last, and there before it moves", async () => {
    const ways: Keyframe[][] = [];
    const was = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, frames: Keyframe[]) {
      if (this.closest(".gc-marks")) ways.push(frames);
      return { play() {}, pause() {}, cancel() {}, updatePlaybackRate() {} } as unknown as Animation;
    } as typeof Element.prototype.animate;
    try {
      await open(rtx3070, [...GAME, r("power", "8-Pin #1 Power", 174), r("power", "PCIe Slot Power", 41)]);
      await waitFor(() => expect(ways.length).toBeGreaterThan(0));
      for (const way of ways) {
        expect([way[0].offset, way.at(-1)!.offset]).toEqual([0, 1]);
        for (const f of way) expect(f.transform).toMatch(/^translate\([\d.]+px, [\d.]+px\)$/);
      }
      for (const mark of document.querySelectorAll<HTMLElement>(".gc-marks i")) expect(mark.style.transform).toMatch(/^translate\([\d.]+px, [\d.]+px\)$/);
    } finally { Element.prototype.animate = was; }
  });

  it("draws nothing moving, and no reading as live, once readings stop", async () => {
    await open(rtx3070, GAME, () => ({ online: false }));
    expect(document.querySelector(".gc.is-still")).toBeTruthy();
    expect(document.querySelector(".gc-marks")).toBeNull();
    expect(screen.queryByText("Holds it back")).toBeNull();
  });
  it("leaves out what a card doesn't read, instead of a dash", async () => {
    await open(rx6700xt, [r("load", "GPU Core", 40)]);
    const text = document.querySelector(".gc-says")!.textContent!;
    expect(text).toContain("40% busy");
    expect(text).not.toMatch(/undefined|NaN|–/);
  });
});

describe("Resizable BAR", { timeout: 20_000 }, () => {
  it("is quiet on a PC the card's maker doesn't list, and says the board may not have it", async () => {
    await open(rtx3070, REST, (pc) => ({ parts: { ...pc.parts, cpu: { ...pc.parts!.cpu, name: "Intel Core i7-9700" }, motherboard: { ...pc.parts!.motherboard, name: "MSI Z370 PC PRO (MS-7B49)" } } }));
    fireEvent.click(places().getByRole("tab", { name: "Slot" }));
    expect(screen.getByText("Your board may not have it")).toBeTruthy();
    expect(places().getByRole("tab", { name: "Slot" }).querySelector("i")).toBeNull();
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
