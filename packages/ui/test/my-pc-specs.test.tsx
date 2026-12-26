// My PC is what the PC has: no page of it shows a live number, its tables mark the entry that applies right now and hold
// that mark steady, the tabs that left it still land, and every part leads back to the 3D PC.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PC, Reading } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import { i79700 } from "../../core/test/fixtures/units/cpu";
import { rtx3070 } from "../../core/test/fixtures/units/gpu";
import { jasonRam } from "../../core/test/fixtures/units/ram";
import { WithUnits } from "./part-units";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) => new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");
const { AppProvider, useActions, useUI } = await import("../src/state");
const { PCPage } = await import("../src/pages/PCPage");
const { useSteady } = await import("../src/components/sheet");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const r = (type: Reading["type"], name: string, value: number, part = "cpu", text?: string): Reading => ({ id: `${type} ${name}`, part, name, type, value, ...(text ? { text } : {}) });
/** No two readings are quite the same. */
let tick = 0;
/** A processor with this many of its eight cores busy. */
const busy = (n: number, more: Reading[] = []) => [r("clock", "CPU Clock", 3831 + (tick++ % 7)), r("temperature", "CPU Package", 63), r("load", "CPU Total", n * 12), r("power", "CPU Package", 41.7), ...Array.from({ length: 8 }, (_, i) => r("load", `CPU Core #${i + 1}`, i < n ? 88 : 3)), ...more];

/** A PC whose next reading is whenever the test says. */
class Told extends WithUnits {
  say: (readings: Reading[], also?: Partial<PC>) => void = () => {};
  constructor(units: ConstructorParameters<typeof WithUnits>[0], private first: Reading[]) { super(units, first); }
  override watch(id: string, cb: (pc: PC) => void) {
    const part = this.first[0]?.part;
    let last: PC | undefined;
    const stop = super.watch(id, (pc) => { if (!last) { last = pc; cb(pc); } });
    this.say = (readings, also) => act(() => cb((last = { ...last!, ...also, readings: [...(last!.readings ?? []).filter((x) => x.part !== part), ...readings] })));
    return stop;
  }
}
const open = async (hash: string, client: DemoClient = new DemoClient(), pc?: string) => {
  if (pc) localStorage.setItem("rig.pc", pc);
  location.hash = hash;
  render(<RigApp client={client} />);
  await waitFor(() => expect(document.querySelector("#main h1")).toBeTruthy(), { timeout: 10_000 });
};
const table = (name: string | RegExp) => screen.getByRole("table", { name });
/** What a table marks: its column's name or its row's, or null. */
const marked = (name: string | RegExp) => [...table(name).querySelectorAll("thead th.now, tr.now > th")].map((x) => x.textContent!.replace(/\s+/g, " ").trim());

describe("no live number on My PC", { timeout: 30_000 }, () => {
  /** Every sensor of the demo reads something no fact could: seen on a page, it's a live figure. */
  class Odd extends DemoClient {
    override watch(id: string, cb: (pc: PC) => void) {
      return super.watch(id, (pc) => cb({ ...pc,
        parts: Object.fromEntries(Object.entries(pc.parts ?? {}).map(([k, p]) => [k, { ...p, ...(p.temp === undefined ? {} : { temp: 47.77 }), ...(p.load === undefined ? {} : { load: 31.77 }), ...(p.fan === undefined ? {} : { fan: 7771 }) }])),
        readings: pc.readings?.map((x) => ({ ...x, value: x.value == null ? x.value : x.type === "temperature" ? 47.77 : x.type === "fan" ? 7771 : x.type === "load" || x.type === "control" ? 31.77 : x.type === "clock" ? 7771.7 : 7.771 })),
        ...(pc.battery ? { battery: { ...pc.battery, level: 31.77, watts: 7.77 } } : {}) }));
    }
  }
  const pages = [["demo-atlas", "cpu"], ["demo-atlas", "gpu"], ["demo-atlas", "ram"], ["demo-atlas", "ssd"], ["demo-atlas", "motherboard"], ["demo-atlas", "fans"], ["demo-atlas", "psu"], ["demo-atlas", "case"], ["demo-pebble", "cpu"], ["demo-pebble", "gpu"], ["demo-pebble", "battery"], ["demo-pebble", "board"], ["demo-pebble", "fans"]] as const;
  it.each(pages)("%s: %s", async (pc, part) => {
    const has = await new DemoClient().machines();
    if (!has.find((p) => p.id === pc)?.parts?.[part]) return;
    await open(`pc/${part}`, new Odd(), pc);
    const tabs = screen.queryAllByRole("tab").map((t) => t.textContent!);
    for (const t of tabs.length ? tabs : [null]) {
      if (t) fireEvent.click(screen.getByRole("tab", { name: t }));
      const text = document.querySelector("#main")!.textContent!, said = [...document.querySelectorAll("#main [aria-label], #main [aria-valuetext]")].map((e) => `${e.getAttribute("aria-label")} ${e.getAttribute("aria-valuetext")}`).join(" ");
      expect(`${t}: ${(`${text} ${said}`).match(/47\.8|48°|118°|32%|31\.8|7,?77[12]|7\.77/g) ?? "none"}`).toBe(`${t}: none`);
    }
    expect(tabs).not.toEqual(expect.arrayContaining(["Sensors"]));
    expect(tabs).not.toEqual(expect.arrayContaining(["Tuning"]));
    expect(screen.queryByRole("radio", { name: "Simple" })).toBeNull();
  });
  it("lists each part with the one fact that matters", async () => {
    await open("pc", new Odd());
    const list = await screen.findByRole("list", { name: "Parts" });
    expect(list.textContent).not.toMatch(/°|% busy|rpm/);
    expect(within(list).getByRole("button", { name: /^Processor/ }).textContent).toMatch(/\d+ cores$/);
    expect(within(list).getByRole("button", { name: /^Memory/ }).textContent).toMatch(/\d+ GB at \d{4}$/);
    expect(within(list).getByRole("button", { name: /^Storage/ }).textContent).toMatch(/TB$/);
  });
});

describe("the mark for what applies right now", { timeout: 30_000 }, () => {
  const BOOST = "Boost by cores in use, GHz";
  it("follows the cores that are busy, one reading late, with no figure beside it", async () => {
    const client = new Told([i79700], busy(8));
    await open("pc/cpu", client);
    await waitFor(() => expect(marked(BOOST)).toEqual(["8, busy now"]));
    client.say(busy(2));
    expect(marked(BOOST)).toEqual(["8, busy now"]);
    client.say(busy(2));
    expect(marked(BOOST)).toEqual(["2, busy now"]);
    expect(within(table(BOOST)).queryByText(/3\.83/)).toBeNull();
    // Said once, in a word.
    expect([...document.querySelectorAll(".ps-now")].map((x) => x.textContent)).toEqual(["Now"]);
  });
  it("doesn't jump between neighbours each second, and marks nothing once readings stop", async () => {
    const client = new Told([i79700], busy(4));
    await open("pc/cpu", client);
    await waitFor(() => expect(marked(BOOST)).toEqual(["4, busy now"]));
    for (const n of [5, 4, 5, 4, 5, 4]) { client.say(busy(n)); expect(marked(BOOST)).toEqual(["4, busy now"]); }
    client.say(busy(4), { pausedSince: new Date().toISOString() } as Partial<PC>);
    expect(marked(BOOST)).toEqual([]);
    expect(document.querySelector(".ps-now")).toBeNull();
  });
  it("moves on from a mark that's wrong even while the readings never agree", () => {
    const seen: (number | undefined)[] = [];
    const At = ({ v, t }: { v?: number; t: number }) => { seen.push(useSteady(v, t)); return null; };
    const { rerender } = render(<At v={8} t={0} />);
    [2, 3, 2, 3, 2].forEach((v, i) => rerender(<At v={v} t={i + 1} />));
    expect(seen.at(-1)).toBe(2);
  });
  it("says which limit holds the processor back", async () => {
    await open("pc/cpu", new Told([i79700], [...busy(8).filter((x) => x.type !== "power"), r("power", "CPU Package", 64.6), r("state", "CPU Limit Reasons", 1, "cpu", "Power limit")]));
    await waitFor(() => expect(marked("Limits")).toEqual(["Long (PL1), 28 s, holds it back now"]));
  });
  it("marks the card's performance level and the PCIe version it runs at", async () => {
    const card = { ...rtx3070, facts: { ...rtx3070.facts, "gpu.clock.states": { cols: ["Level", "GPU", "Memory data clock"], rows: [["P0", "210 to 2100 MHz", "7001 MHz"], ["P2", "210 to 2100 MHz", "6801 MHz"], ["P8", "210 to 2100 MHz", "405 MHz"]] } } };
    const at = (level: string, link: string) => [r("temperature", "GPU Core", 61 + (tick++ % 7), "gpu"), r("load", "GPU Core", 40, "gpu"), r("state", "Performance State", 0, "gpu", level), r("state", "PCIe Link", 0, "gpu", link)];
    const client = new Told([card], at("P0", "x16 3.0"));
    await open("pc/gpu", client);
    await waitFor(() => expect(marked(/^Performance levels/)).toEqual(["P0, now"]));
    expect(marked(/^What PCIe moves/)).toEqual(["3.0, now"]);
    client.say(at("P8", "x16 1.1")); client.say(at("P8", "x16 1.1"));
    expect(marked(/^Performance levels/)).toEqual(["P8, now"]);
    expect(marked(/^What PCIe moves/)).toEqual(["1.1, now"]);
  });
  it("says which of the card's limits holds it back, and nothing while none does", async () => {
    const at = (why: string) => [r("temperature", "GPU Core", 61 + (tick++ % 7), "gpu"), r("load", "GPU Core", 99, "gpu"), r("state", "PerfCap Reason", 1, "gpu", why)];
    const client = new Told([rtx3070], at("Power limit"));
    await open("pc/gpu", client);
    const limit = () => [...document.querySelectorAll<HTMLElement>(".lv-figs dl > div, .lv-figs > *")].find((x) => /^Power limit/.test(x.textContent!))!.textContent;
    await waitFor(() => expect(limit()).toMatch(/holds it back now$/));
    client.say(at("None")); client.say(at("None"));
    await waitFor(() => expect(limit()).not.toMatch(/holds it back/));
  });
  it("marks the memory's profile in use, and none for a speed the sticks don't list", async () => {
    await open("pc/ram", new DemoClient(), "demo-atlas");
    await waitFor(() => expect(table("Timings")).toBeTruthy());
    expect(marked("Timings")).toEqual(["EXPO 1, in use now"]);
    cleanup();
    await open("pc/ram", new WithUnits(jasonRam.map((u) => (u.facts["ram.speed"] ? { ...u, facts: { ...u.facts, "ram.speed": 2800 } } : u))));
    await waitFor(() => expect(table("Timings")).toBeTruthy());
    expect(marked("Timings")).toEqual([]);
  });
});

describe("the tabs that left", { timeout: 30_000 }, () => {
  /** Follows a link to a part's tab as an answer, a finding or Ctrl K does, on My PC alone. */
  const follow = async (part: string, tab: string, pc?: string) => {
    if (pc) localStorage.setItem("rig.pc", pc);
    location.hash = "changes";
    let link: ReturnType<typeof useActions>["openLink"] | undefined;
    const At = () => { link = useActions().openLink; return useUI().route === "pc" ? <PCPage /> : null; };
    render(<AppProvider client={new DemoClient({ optane: true })} fallback={() => null}><At /></AppProvider>);
    await waitFor(() => expect(link).toBeTruthy(), { timeout: 10_000 });
    act(() => link!({ kind: "part", part, tab }));
  };
  it.each([["cpu", "heat", "#performance/cpu"], ["gpu", "sensors", "#performance/gpu"], ["ssd", "heat", /^#performance\/drive-\d+$/], ["motherboard", "sensors", "#performance/motherboard"]] as const)("%s's %s tab is on Performance", async (part, tab, to) => {
    await follow(part, tab);
    await waitFor(() => (typeof to === "string" ? expect(location.hash).toBe(to) : expect(location.hash).toMatch(to)));
    expect(document.querySelector(".part-page")).toBeNull();
  });
  it("a power supply's sensors stay a link to its own page while it gives none", async () => {
    await follow("psu", "sensors");
    await screen.findByRole("heading", { level: 1, name: "Power supply" });
    expect(location.hash).toBe("#pc/psu");
  });
  it("a laptop's board, by the name it has on a desktop", async () => {
    await follow("board", "sensors", "demo-pebble");
    await waitFor(() => expect(location.hash).toBe("#performance/motherboard"));
  });
  it("a part's Tuning is on Tune, with that part's settings in hand", async () => {
    await open("pc/cpu");
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    const search = within(await screen.findByRole("dialog", { name: /Search/ }));
    fireEvent.change(search.getByRole("textbox"), { target: { value: "undervolt graphics" } });
    fireEvent.click((await search.findAllByRole("button", { name: /^Tune the graphics card/ }))[0]);
    await waitFor(() => expect(location.hash).toBe("#tune"));
    await waitFor(() => expect(document.activeElement?.textContent).toMatch(/^(Graphics card|.*curve)/), { timeout: 10_000 });
  });
  it("Specs, the memory test and the drivers stay on the part", async () => {
    await follow("ram", "test");
    await screen.findByRole("tab", { name: "Test", selected: true });
    expect(location.hash).toBe("#pc/ram");
  });
  it("links to the part's readings, and on Storage to the picked drive's where it gives any", async () => {
    await open("pc/gpu");
    expect((await screen.findByRole("link", { name: "See its performance" })).getAttribute("href")).toBe("#performance/gpu");
    fireEvent.click(within(screen.getByRole("navigation", { name: "Parts" })).getByRole("link", { name: "Storage" }));
    const drives = await screen.findByRole("table", { name: "Drives" }), link = () => screen.queryByRole("link", { name: "See its performance" })?.getAttribute("href");
    expect(link()).toBe("#performance/drive-0");
    const picks = within(drives).getAllByRole("button").filter((b) => b.dataset.unit);
    fireEvent.click(picks.at(-1)!);
    await waitFor(() => expect(link()).toBeUndefined());
  });
});

describe("the way back to the 3D PC", { timeout: 30_000 }, () => {
  it("is there from any part, by All parts, by My PC in the sidebar, and by Back", async () => {
    await open("pc");
    fireEvent.click(within(await screen.findByRole("list", { name: "Parts" })).getByRole("button", { name: /^Processor/ }));
    await screen.findByRole("tab", { name: "Specs", selected: true });
    fireEvent.click(within(screen.getByRole("navigation", { name: "Parts" })).getByRole("link", { name: "Memory" }));
    await waitFor(() => expect(location.hash).toBe("#pc/ram"));
    expect(within(screen.getByRole("navigation", { name: "Parts" })).getByRole("link", { name: "Memory" }).getAttribute("aria-current")).toBe("page");
    await screen.findByRole("tab", { name: "Test" });
    fireEvent.click(screen.getByRole("button", { name: "All parts" }));
    await screen.findByRole("list", { name: "Parts" });
    await waitFor(() => expect(location.hash).toBe("#pc"));
    fireEvent.click(within(screen.getByRole("list", { name: "Parts" })).getByRole("button", { name: /^Motherboard/ }));
    await screen.findByRole("tab", { name: "Slots" });
    fireEvent.click(screen.getAllByRole("link", { name: /^My PC/ })[0]);
    await screen.findByRole("list", { name: "Parts" });
  });
  it("has the four tabs of what the PC has, and Windows and Tune have the rest", async () => {
    const tabs = (name: string) => within(screen.getByRole("navigation", { name })).getAllByRole("link").map((a) => a.textContent);
    await open("pc");
    expect(tabs("My PC")).toEqual(["Parts", "Devices", "Upgrades", "Manuals and drivers"]);
    cleanup(); await open("sleep");
    expect(screen.getByRole("heading", { level: 1, name: "Windows" })).toBeTruthy();
    expect(tabs("Windows")).toEqual(["Settings", "Safety", "Sleep and wake", "Apps and setup"]);
    expect(screen.getByRole("link", { name: "Sleep and wake", current: "page" })).toBeTruthy();
    cleanup(); await open("test");
    expect(screen.getByRole("heading", { level: 1, name: "Tune" })).toBeTruthy();
    expect(tabs("Tune")).toEqual(["Tuning", "Tests"]);
  });
});
