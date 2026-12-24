// The motherboard's page as a person uses it: the board from above with what's in each slot, its lanes with their traffic,
// its heat and volts, and what still fits. On a board Rig knows, on one it only knows the size of, and on a laptop.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FactTable, PC, Reading, UnitFacts } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import { z370 } from "../../core/test/fixtures/units/motherboard";
import { jasonDrives } from "../../core/test/fixtures/units/ssd";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) => new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");
const { railWords } = await import("../src/pages/board/BoardViews");

/** What the browser was last told to do with each thing that moves. */
let moving: Map<Element, { on: boolean; rate: number }>, seen: (on: boolean) => void;
beforeEach(() => {
  localStorage.clear(); location.hash = "";
  moving = new Map();
  const looks: [(e: object[]) => void, Element][] = [];
  seen = (on) => act(() => looks.forEach(([fn, target]) => fn([{ target, isIntersecting: on }])));
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
  vi.stubGlobal("IntersectionObserver", class { constructor(private fn: (e: object[]) => void) {} observe(el: Element) { looks.push([this.fn, el]); } unobserve() {} disconnect() {} });
  Element.prototype.animate = function (this: Element, _f: unknown, o: KeyframeAnimationOptions) {
    const s = { on: false, rate: 1 };
    if (o.iterations === Infinity) moving.set(this, s);
    return { play: () => { s.on = true; }, pause: () => { s.on = false; }, cancel: () => { moving.delete(this); }, updatePlaybackRate: (r: number) => { s.rate = r; } } as unknown as Animation;
  };
});
const hide = (state: string) => act(() => { Object.defineProperty(document, "visibilityState", { value: state, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
afterEach(() => { hide("visible"); cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.documentElement.removeAttribute("data-motion"); delete (Element.prototype as { animate?: unknown }).animate; });

/** A demo PC with other facts or readings, and a way to send it more. */
async function open(pc = "atlas", { units, more }: { units?: (own: UnitFacts[]) => UnitFacts[]; more?: (pc: PC) => Partial<PC> } = {}) {
  localStorage.setItem("rig.pc", `demo-${pc}`);
  const client = new DemoClient({ optane: true }), machines = client.machines.bind(client), watch = client.watch.bind(client);
  let extra: (pc: PC) => Partial<PC> = more ?? (() => ({})), send = () => {};
  const change = (p: PC): PC => { const own = { ...p, ...(units && { units: units(p.units ?? []) }) }; return { ...own, ...extra(own) }; };
  client.machines = async () => (await machines()).map(change);
  client.watch = (id, fn) => watch(id, (p) => { send = () => fn(change(p)); send(); });
  location.hash = `pc/${pc === "pebble" || pc === "comet" ? "board" : "motherboard"}`;
  render(<RigApp client={client} />);
  await waitFor(() => expect(document.querySelector(".part-page h1")).toBeTruthy(), { timeout: 5000 });
  return { send: (next: (pc: PC) => Partial<PC>) => act(() => { extra = next; send(); }) };
}
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const board = () => screen.getByRole("region", { name: "The board" });
const views = () => within(within(board()).getByRole("group", { name: "Look at" })).getAllByRole("button");
const look = (name: string) => fireEvent.click(views().find((b) => b.textContent === name)!);
/** What's beside the board now: each name with the line under it. */
const names = () => [...board().querySelectorAll(".bp-cs:not([aria-hidden]) .bp-c")].map((c) => [text(c.querySelector("b")), text(c.querySelector("span"))].filter(Boolean).join(" | "));
const lane = (name: string) => [...board().querySelectorAll<HTMLElement>(".bl-row")].find((r) => text(r.querySelector("b")).startsWith(name))!;
const line = () => text(document.querySelector(".part-status"));
const withBoard = (change: (f: UnitFacts["facts"]) => UnitFacts["facts"]) => (own: UnitFacts[]) => own.map((u) => (u.part === "motherboard" ? { ...u, facts: change(u.facts) } : u));
const NONE = { why: "unsupported" as const };

describe("a board Rig knows", { timeout: 20_000 }, () => {
  it("opens on what's in it, each part at its slot, and says which drive is held back", async () => {
    await open();
    expect(views().map((b) => b.textContent)).toEqual(["What's in it", "Lanes", "Heat", "Volts", "Add a part"]);
    expect(names()).toEqual(expect.arrayContaining(["Ryzen 7 7800X3D | AM5 socket", "990 PRO 2 TB | On 2 of 4 lanes", "RTX 4070 SUPER | PCI_E1, x16 4.0", "Free | M2_3, x4 4.0", "Free | PCI_E3, x1 3.0", "2 of 4 sticks | Takes 192 GB", "BarraCuda 4 TB | SATA, D:, 3 ports free", "AMD B650 | Chipset"]));
    expect(line()).toContain("990 PRO 2 TB runs on 2 of 4 lanes");
    expect(within(board()).queryByText(/^Typical/)).toBeNull();
  });
  it("opens the link in full from the line under the name, with the free slot that would do better", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "See it" }));
    const sheet = await screen.findByRole("dialog", { name: "990 PRO 2 TB" });
    expect(text(sheet)).toMatch(/On 2 of 4 lanes.*M2_2 is free, and runs at x4 4\.0.*Link nowx2 4\.0.*Slot at mostx4 4\.0/);
  });
  it("lights a place with its name, and leads from it to the slot on the 3D board", async () => {
    await open();
    const card = screen.getByRole("button", { name: /^RTX 4070 SUPER/ });
    fireEvent.pointerOver(card);
    expect(board().querySelector('.bp-plan [data-item="pcie1"]')!.classList.contains("on")).toBe(true);
    fireEvent.click(card);
    await waitFor(() => expect(screen.getByRole("tab", { name: "Slots" }).getAttribute("aria-selected")).toBe("true"));
  });
  it("opens on the view picked last time", async () => {
    await open(); look("Volts"); cleanup();
    await open();
    expect(views().find((b) => b.getAttribute("aria-pressed") === "true")!.textContent).toBe("Volts");
  });
  it("says what warms where, and each voltage at its place, with its own history on a press", async () => {
    await open();
    look("Heat");
    expect(names().map((n) => n.replace(/^\d+°C/, "°C"))).toEqual(["°C | Processor socket", "°C | Power stages", "°C | Chipset", "°C | The board"]);
    look("Volts");
    expect(names()).toEqual(expect.arrayContaining(["1.40 V | Memory", "12.10 V | +12 V", "3.10 V | CMOS battery"]));
    fireEvent.click(screen.getByRole("button", { name: /CMOS battery/ }));
    expect(text(await screen.findByRole("dialog"))).toMatch(/3\.100 V now.*Lowest.*Highest/);
  });
  it("shows where a part would go only from the slots' own record", async () => {
    await open();
    look("Add a part");
    const group = within(screen.getByRole("group", { name: "Part to add" }));
    expect(group.getAllByRole("button").map(text)).toEqual(["M.2 SSD2 free", "SATA drive3 free", "Memory2 free", "Graphics cardSwap", "Wi-Fi or sound card2 free", "USB device3 free"]);
    fireEvent.click(group.getByRole("button", { name: /^M\.2/ }));
    expect(board().querySelector(".bp-plan [data-look=\"pick\"]")!.getAttribute("data-item")).toBe("m2-2");
    expect(text(board().querySelector(".bp-ans"))).toBe("M2_2x4 4.0, 7.9 GB/sAlso free: M2_3");
    fireEvent.click(group.getByRole("button", { name: /^Wi-Fi/ }));
    expect(text(board().querySelector(".bp-ans"))).toContain("With something in both, M2_3 and PCI_E2 each run at x2.");
    // Nothing on the board's record says that a part switches nothing off, so nothing here does.
    expect(text(board())).not.toMatch(/switch(es)? off/i);
  });
});

const jason = { units: (own: UnitFacts[]) => [z370, ...jasonDrives, ...own.filter((u) => u.part !== "motherboard" && u.part !== "ssd")] };

describe("a board of which only the size is known", { timeout: 20_000 }, () => {
  it("opens on its lanes, and says the drawing is a typical board's", async () => {
    await open("forge");
    expect(views().find((b) => b.getAttribute("aria-pressed") === "true")!.textContent).toBe("Lanes");
    expect(text(lane("GTX 1080"))).toContain("PCI_E1, x16 3.0");
    look("What's in it");
    expect(within(board()).getByText("Typical ATX board")).toBeTruthy();
    expect(names().some((n) => n.startsWith("Free"))).toBe(false);
    look("Add a part");
    const m2 = screen.getByRole("button", { name: /^M\.2 SSD/ });
    expect(text(m2)).toBe("M.2 SSDNot known");
    fireEvent.click(m2);
    expect(screen.getByRole("button", { name: "Look in the manual" })).toBeTruthy();
  });
  it("puts Jason's parts on their own side, and the free slot nobody can place in a group of its own", async () => {
    await open("forge", jason);
    look("Lanes");
    const sides = [...board().querySelectorAll(".bl-side")].map((s) => [text(s.querySelector(".bl-chip b, p")), ...[...s.querySelectorAll(".bl-row b")].map((b) => text(b))]);
    expect(sides[0].slice(0, 3)).toEqual(["Processor", expect.stringMatching(/^Memory/), "RTX 3070"]);
    expect(sides[1][0]).toBe("Chipset");
    expect(sides.at(-1)![0]).toBe("Rig can't place these");
    expect(sides.at(-1)).toContain("PCI_E2 free");
    // Intel's link isn't shown by Windows, so no speed is made up for it.
    expect(text(board().querySelector(".bl-trunk"))).toMatch(/Everything below shares it$/);
    expect(text(board().querySelector(".bl-trunk"))).not.toMatch(/%/);
  });
  it("draws a small board as the size it is", async () => {
    await open("forge", { more: (p) => ({ parts: { ...p.parts, motherboard: { ...p.parts!.motherboard, maker: "Gigabyte", model: "B760I AORUS PRO" } } }) });
    look("What's in it");
    expect(within(board()).getByText("Typical Mini-ITX board")).toBeTruthy();
    expect(board().querySelector(".bp-plan .pcb")!.getAttribute("height")).toBe("170");
  });
});

describe("what isn't there", { timeout: 20_000 }, () => {
  it("has no Lanes where nothing says how the board is wired", async () => {
    await open("atlas", { units: withBoard((f) => ({ ...f, "motherboard.slots": NONE, "motherboard.direct": NONE })) });
    expect(views().map((b) => b.textContent)).not.toContain("Lanes");
    expect(names()).toContain("AMD B650 | Chipset");
  });
  it("drops the heat and volts of a board that reads fewer than two of them", async () => {
    await open("atlas", { more: (p) => ({ readings: p.readings!.filter((r) => r.part !== "motherboard") }) });
    expect(views().map((b) => b.textContent)).toEqual(["What's in it", "Lanes", "Add a part"]);
  });
  it("draws no board for a laptop: its lanes, and nothing to add where all of it is built in", async () => {
    await open("pebble");
    expect(views().map((b) => b.textContent)).toEqual(["Lanes"]);
    expect(board().querySelector(".bp-plan")).toBeNull();
    expect(text(lane("Memory"))).toContain("Built in");
  });
  it("says a USB drive on a slow link in the head and at its place, and what to try", async () => {
    await open("atlas", { units: withBoard((f) => {
      const t = f["motherboard.usbPorts"] as FactTable, bad: FactTable["rows"][number] = [1, 9, "USB 3", "Backup Plus", "3.0", "480 Mbit/s", "5 Gbit/s", "500 mA", "Seagate", "0BC2:AB24", null];
      return { ...f, "motherboard.slots": NONE, "motherboard.usbPorts": { ...t, rows: [...t.rows, bad] } };
    }) });
    expect(line()).toContain("Backup Plus runs at USB 2 speed");
    expect(names().find((n) => /USB in use/.test(n))).toBe("3 of 6 USB in use | 1 runs slow");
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

const flow = (rs: Reading[] | undefined, of: Record<string, number>) => (rs ?? []).map((r) => (r.type === "throughput" && of[r.name] !== undefined ? { ...r, value: of[r.name] } : r));
const REST = { "GPU PCIe Rx": 0, "GPU PCIe Tx": 0, "Read Rate": 0, "Write Rate": 0 }, BUSY = { "GPU PCIe Rx": 3.1e9, "GPU PCIe Tx": 2e8, "Read Rate": 1.2e9, "Write Rate": 0 };
/** The marks on a row's lanes: whether they run, and how fast. */
const marks = (name: string) => moving.get(lane(name).querySelector(".bl-pipe > i")!)!;
const running = () => [...moving.values()].filter((m) => m.on).length;

describe("what moves", { timeout: 20_000 }, () => {
  it("runs the marks at the pace of the traffic, and only where something counts it", async () => {
    const pc = await open("atlas", { more: (p) => ({ readings: flow(p.readings, REST) }) });
    look("Lanes"); seen(true);
    expect(text(lane("RTX 4070 SUPER"))).toContain("Quiet");
    expect(marks("RTX 4070 SUPER").on).toBe(false);
    // Sound is there and nobody counts it: no figure, and not Quiet.
    expect(text(lane("Sound"))).toBe("Sound Realtek ALC897Built in");
    const tall = [...board().querySelectorAll(".bl-dev")].map((r) => r.children.length);
    pc.send((p) => ({ readings: flow(p.readings, BUSY) }));
    expect(text(lane("RTX 4070 SUPER"))).toContain("3.3 GB/s");
    expect(marks("RTX 4070 SUPER").on).toBe(true);
    expect(marks("990 PRO").rate).toBeGreaterThan(marks("RTX 4070 SUPER").rate);
    expect(marks("Sound").on).toBe(false);
    expect([...board().querySelectorAll(".bl-dev")].map((r) => r.children.length)).toEqual(tall);
  });
  it("stands still on another view, off screen, in a hidden window, with motion off, and once the page is left", async () => {
    await open("atlas", { more: (p) => ({ readings: flow(p.readings, BUSY) }) });
    look("Lanes"); seen(true);
    expect(marks("990 PRO").on).toBe(true);
    look("Heat"); expect(marks("990 PRO").on).toBe(false);
    look("Lanes"); expect(marks("990 PRO").on).toBe(true);
    seen(false); expect(running()).toBe(0);
    seen(true); hide("hidden"); expect(running()).toBe(0);
    hide("visible"); expect(running()).toBeGreaterThan(0);
    document.documentElement.setAttribute("data-motion", "reduce");
    await waitFor(() => expect(running()).toBe(0));
    fireEvent.click(screen.getByRole("tab", { name: "BIOS" }));
    await waitFor(() => expect(document.querySelector(".bl")).toBeNull());
    expect(moving.size).toBe(0);
  });
  it("moves nothing once readings stop, and keeps the last ones", async () => {
    await open("atlas", { more: (p) => ({ online: false, readings: flow(p.readings, BUSY) }) });
    look("Lanes"); seen(true);
    expect(running()).toBe(0);
    expect(text(lane("990 PRO"))).toContain("1.2 GB/s");
    expect(board().className).toContain("is-still");
  });
});

describe("the fans on its headers", { timeout: 20_000 }, () => {
  it("lists each with its speed, turning, and one that stands still as not spinning", async () => {
    await open("atlas", { more: (p) => ({ readings: p.readings!.map((r) => (r.type === "fan" && r.name === "Fan #2" ? { ...r, value: 0 } : r)) }) });
    seen(true);
    const fans = within(screen.getByRole("region", { name: "Fan headers" })).getAllByRole("listitem");
    expect(text(fans[0])).toMatch(/^Fan #1[\d,]+ rpm/);
    expect(text(fans[1])).toMatch(/^Fan #2Not spinning/);
    expect(fans.map((f) => moving.get(f.querySelector("svg")!)!.on).slice(0, 2)).toEqual([true, false]);
  });
});
