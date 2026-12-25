// The Simple pages of the four main parts, and the switch between them and everything Rig knows of a part.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Reading, UnitFacts } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import { openDetail } from "../src/components/DetailSheet";
import { roundTicks, spansOf, spread } from "../src/pages/simple/chartScale";
import { units as ownUnits } from "../../core/test/fixtures/z370";
import { i713700k, i79700, r5600x } from "../../core/test/fixtures/units/cpu";
import { rtx3070 } from "../../core/test/fixtures/units/gpu";
import { jasonRam } from "../../core/test/fixtures/units/ram";
import { WithUnits } from "./part-units";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const r = (type: Reading["type"], name: string, value: number, part = "cpu", text?: string): Reading => ({ id: `${type} ${name}`, part, name, type, value, ...(text ? { text } : {}) });
/** Eight busy cores held at their power limit, as the helper reads them. */
const working = (mhz = 3830) => [r("clock", "CPU Clock", mhz), r("temperature", "CPU Package", 63), r("load", "CPU Total", 68), r("power", "CPU Package", 64.6), r("state", "CPU Limit Reasons", 1, "cpu", "Power limit"),
  ...Array.from({ length: 8 }, (_, i) => r("load", `CPU Core #${i + 1}`, 80)), ...Array.from({ length: 8 }, (_, i) => r("clock", `Core #${i + 1} Clock`, mhz))];
const cpuK: UnitFacts = { ...i79700, name: "Intel Core i7-9700K", facts: { ...i79700.facts, "cpu.brand": "Intel(R) Core(TM) i7-9700K CPU @ 3.60GHz", "cpu.unlocked": "Multiplier unlocked", "cpu.turboRatios": "51x with 1 to 8", "cpu.pl1": 180 } };

/** Five minutes of every one of these, a little under what it reads now, kept as the Rig app keeps them. */
class Kept extends WithUnits {
  constructor(units: UnitFacts[], private now: Reading[]) { super(units, now); }
  override traces() {
    const points = (v: number) => Array.from({ length: 150 }, (_, i) => ({ t: i * 2000, v: i === 149 ? v : v * 0.98 }));
    const at = (id: string) => this.now.find((x) => x.id === id);
    return { since: 0, get: (id: string) => { const v = at(id)?.value; return v == null ? undefined : { min: v * 0.98, max: v, avg: v, points: points(v) }; }, words: (id: string) => at(id)?.text, reset: () => {}, subscribe: () => () => {} } as unknown as ReturnType<DemoClient["traces"]>;
  }
}

const shows = () => document.querySelector("[data-view=simple]");
async function open(part: string, client: DemoClient = new DemoClient(), view: "Simple" | "Full" | null = "Simple") {
  location.hash = `pc/${part}`;
  render(<RigApp client={client} />);
  const pick = await screen.findByRole("radio", { name: "Simple" }, { timeout: 10_000 });
  if (view === "Simple") { fireEvent.click(pick); await waitFor(() => expect(shows()).toBeTruthy()); }
  return document.querySelector<HTMLElement>("#main")!;
}
/** "Clock: 3.83 GHz | of 4.30 GHz (43x) allowed", with what's struck through between ~ marks. */
const words = (el: Element) => { const c = el.cloneNode(true) as Element; c.querySelectorAll(".sr-only").forEach((x) => x.remove()); c.querySelectorAll("s").forEach((x) => { x.textContent = `~${x.textContent}~`; }); return c.textContent!.replace(/\s+/g, " ").trim(); };
const figures = () => Object.fromEntries([...document.querySelectorAll(".sp-figs dl > div")].map((d) => [d.querySelector("dt")!.textContent!, [...d.querySelectorAll("dd")].map(words).filter(Boolean).join(" | ")]));
const rows = () => Object.fromEntries([...document.querySelectorAll(":is(.sp-lists, .sp-strip) dl > div")].map((d) => [d.querySelector("dt")!.textContent!, words(d.querySelector("dd")!)]));
const cells = (row: RegExp) => within(screen.getByRole("table", { name: "Boost by cores in use, GHz" })).getAllByRole("row", { name: row })[0].querySelectorAll("td");

describe("Simple and Full", { timeout: 20_000 }, () => {
  it("opens on Full, and keeps what was picked for all four parts and the next start", async () => {
    await open("cpu", undefined, null);
    expect(screen.getByRole("radio", { name: "Full" }).getAttribute("aria-checked")).toBe("true");
    expect(shows()).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Simple" }));
    await waitFor(() => expect(shows()).toBeTruthy());
    for (const part of ["gpu", "ram", "ssd"]) {
      cleanup();
      await open(part, undefined, null);
      await waitFor(() => expect(shows(), part).toBeTruthy());
    }
    fireEvent.click(screen.getByRole("radio", { name: "Full" }));
    await waitFor(() => expect(shows()).toBeNull());
    cleanup();
    await open("cpu", undefined, null);
    expect(shows()).toBeNull();
  });

  it("is on the first tab of those four alone", async () => {
    await open("cpu", undefined, null);
    fireEvent.click(screen.getByRole("tab", { name: "Sensors" }));
    await waitFor(() => expect(screen.queryByRole("radio", { name: "Simple" })).toBeNull());
    cleanup();
    location.hash = "pc/motherboard";
    render(<RigApp client={new DemoClient()} />);
    await screen.findByRole("tab", { name: "Specs", selected: true }, { timeout: 10_000 });
    expect(screen.queryByRole("radio", { name: "Simple" })).toBeNull();
  });

  it("shows Full for a fact that was searched for, and still opens on Simple the next time", async () => {
    await open("cpu", new Kept([i79700], working()));
    openDetail("fact-cpu", "cpu.microcode");
    await waitFor(() => expect(shows()).toBeNull());
    await waitFor(() => expect(document.querySelector('[data-fact~="cpu.microcode"]')).toBeTruthy());
    expect(localStorage.getItem("rig.view")).toBe("simple");
    // Another part, and back.
    for (const part of ["gpu", "cpu"]) {
      location.hash = `pc/${part}`; window.dispatchEvent(new HashChangeEvent("hashchange"));
      await waitFor(() => expect(shows(), part).toBeTruthy());
    }
  });
});

describe("The simple processor page", { timeout: 20_000 }, () => {
  it("holds its clock against what it allows with the cores busy now, and says what holds it back", async () => {
    await open("cpu", new Kept([i79700], working()));
    expect(figures()).toEqual({ Clock: "3.83GHz | of 4.30 GHz (43x) allowed", Usage: "68%", Temperature: "63°C | limit 100°C", Power: "65W | limit 65 W", "Held back by": "Power limit" });
    const chart = screen.getByRole("region", { name: "Clock, last 5 minutes" });
    expect([...chart.querySelectorAll(".sp-end, .sp-gap")].map(words)).toEqual(["0.47lost to power limit", "3.83 now", "4.70 with 1 core busy", "4.30 with 8 cores busy"]);
    expect(chart.querySelector(".sp-held")!.textContent).toBe("Held at the 65 W power limit");
    expect(rows()).toEqual({ Cores: "8", Threads: "8", "Base clock": "3.00 GHz", "L3 cache": "12 MB", Socket: "LGA 1151" });
  });

  it("strikes nothing through on a processor that isn't overclocked", async () => {
    await open("cpu", new Kept([i79700], working()));
    expect([...cells(/^Multiplier/)].map(words)).toEqual(["47x", "46x", "45x", "45x", "43x", "43x", "43x", "43x"]);
    expect(document.querySelector("#main s")).toBeNull();
  });

  it("draws its clock as a line", async () => {
    await open("cpu", new Kept([i79700], working()));
    expect(document.querySelector(".sp-line, .sp-chart path.line")!.getAttribute("d")).toMatch(/^M[\d.]+ [\d.]+L/);
  });

  it("says nothing of what holds it back where the processor's word is one Rig doesn't know", async () => {
    await open("cpu", new Kept([i79700], working().map((x) => (x.type === "state" ? { ...x, text: "A limit on another part of the chip" } : x))));
    expect(figures()).not.toHaveProperty("Held back by");
  });

  it("strikes the published boost and its multiplier through beside what they're set to", async () => {
    await open("cpu", new Kept([cpuK], working(5100)));
    expect(figures().Clock).toBe("~4.90~ 5.10GHz | ~49x~ 51x, overclocked");
    // Nobody publishes a boost for more cores, so only the first has a stock value.
    expect([...cells(/^Allowed/)].map(words)).toEqual(["~4.90~ 5.10", ...Array(7).fill("5.10")]);
    expect([...cells(/^Multiplier/)].map(words)).toEqual(["~49x~ 51x", ...Array(7).fill("51x")]);
  });

  it("doesn't call a clock at rest overclocked, only its limit", async () => {
    await open("cpu", new Kept([cpuK], [r("clock", "CPU Clock", 1200), r("load", "CPU Total", 3)]));
    expect(figures().Clock).toBe("1.20GHz | of ~4.90~ 5.10 GHz, overclocked");
  });

  it("holds no average clock against one kind of core's limits, and says nothing it can't tell", async () => {
    await open("cpu", new Kept([i713700k], [r("clock", "CPU Clock", 4100), r("load", "CPU Total", 70)]));
    expect([...document.querySelectorAll(".sp-end")].map(words)).toEqual(["4.10 now"]);
    cleanup();
    await open("cpu", new Kept([r5600x], [r("temperature", "CPU Package", 55), r("load", "CPU Total", 20)]));
    expect(figures()).not.toHaveProperty("Held back by");
    expect(screen.getByRole("region", { name: "Temperature, last 5 minutes" })).toBeTruthy();
    expect(document.querySelector("#main")!.textContent).not.toMatch(/NaN|undefined/);
  });

  it("says what it read at a moment, with the arrow keys as with the pointer", async () => {
    await open("cpu", new Kept([i79700], working()));
    const plot = screen.getByRole("slider", { name: "Clock at a moment" });
    expect(plot.getAttribute("aria-valuetext")).toBe("3.83 GHz, now");
    fireEvent.keyDown(plot, { key: "Home" });
    expect(plot.getAttribute("aria-valuetext")).toBe("3.75 GHz, 4 min 58 s ago");
    fireEvent.blur(plot);
    expect(plot.getAttribute("aria-valuetext")).toBe("3.83 GHz, now");
  });
});

describe("The other simple pages", { timeout: 20_000 }, () => {
  const card = [r("temperature", "GPU Core", 70, "gpu"), r("temperature", "GPU Hot Spot", 82, "gpu"), r("load", "GPU Core", 97, "gpu"), r("clock", "GPU Core", 1890, "gpu"), r("power", "GPU Package", 217, "gpu"), r("fan", "GPU Fan", 1851, "gpu")];
  it("says how warm the card runs and what's to spare", async () => {
    await open("gpu", new Kept([rtx3070], card));
    expect(figures()).toMatchObject({ Temperature: "70°C | limit 83°C", Clock: "1890MHz | rated 1725 MHz" });
    expect(words(document.querySelector(".sp-gap")!)).toBe("13°Cto spare");
    expect(rows()).toMatchObject({ "Hot spot": "82°C", Fan: "1,851 rpm" });
  });

  it("names no published memory clock as one that was raised, since a card may be sold with faster memory", async () => {
    await open("gpu", new Kept([{ ...rtx3070, facts: { ...rtx3070.facts, "gpu.clock.memory": 2250 } }], card));
    expect(document.querySelector("#main s")).toBeNull();
  });

  it("says nothing holds the card back only where its driver says so", async () => {
    const cool = card.map((x) => (x.type === "power" ? { ...x, value: 120 } : x));
    for (const [text, says] of [["None", "Nothing"], ["Idle", "Nothing"], ["Slowed down, and the driver doesn't say why", undefined], [undefined, undefined]] as const) {
      await open("gpu", new Kept([rtx3070], text ? [...cool, r("state", "PerfCap Reason", 1, "gpu", text)] : cool));
      expect(figures()["Held back by"], text).toBe(says);
      cleanup();
    }
  });

  it("strikes the card's own boost through when it's set higher", async () => {
    await open("gpu", new Kept([{ ...rtx3070, facts: { ...rtx3070.facts, "gpu.clock.boost": 1825 } }], card));
    expect(figures().Clock).toBe("1890MHz | boost ~1725~ 1825 MHz");
  });

  it("strikes the memory's rating through beside what it runs at, with how much faster that is", async () => {
    await open("ram", new Kept(ownUnits.filter((u) => u.part === "ram"), [r("data", "Memory Used", 13.4, "ram")]));
    expect(figures()).toMatchObject({ "In use": "13.4GB | of 32 GB", "Runs at": "~2400~ 2933MT/s | overclocked, 1.22x its rating", "Rated timing": "CL16 | at 2400 MT/s" });
    expect(rows()).toMatchObject({ "Sticks 1 and 2": "8 GB BLS8G4D240FSC.16FARG", "Sticks 3 and 4": "8 GB BLS8G4D240FSC.16FBD" });
    expect(words(document.querySelector(".sp-gap")!)).toBe("18.6 GBfree");
  });

  it("says memory under its rating is under it, with no finding needed", async () => {
    const slow = jasonRam.map((u) => ({ ...u, facts: { ...u.facts, "ram.speed": 2666 } }));
    await open("ram", new Kept(slow, [r("data", "Memory Used", 13.4, "ram")]));
    expect(figures()["Runs at"]).not.toMatch(/its rated speed/);
    expect(figures()["Runs at"]).toMatch(/^2666MT\/s \| under/);
  });

  it("draws every drive with what's free, how it's doing, and opens the way to clear it", async () => {
    await open("ssd");
    const names = [...document.querySelectorAll(".sp-drive p > b")].map((b) => b.textContent!);
    expect(names.length).toBeGreaterThan(1);
    // A row opens its drive's sheet, where a finding about it is.
    const row = within(screen.getByRole("table", { name: "Drives" })).getAllByRole("button")[0];
    fireEvent.click(row);
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Close" }));
    fireEvent.click(await screen.findByRole("button", { name: /can be cleared$/ }));
    expect(await screen.findByRole("dialog", { name: "Clear leftovers" })).toBeTruthy();
  });

  it("names no size to clear on a page that can't read one", async () => {
    await open("ssd", Object.assign(new DemoClient(), { cleanupSizes: undefined }));
    expect(screen.queryByRole("button", { name: /can be cleared$/ })).toBeNull();
  });

  it("keeps its figures where only the newest reading is known, and draws no chart", async () => {
    vi.spyOn(DemoClient.prototype, "traces").mockReturnValue(null as never);
    await open("cpu", new WithUnits([i79700], working()));
    expect(figures().Clock).toMatch(/^3\.83GHz/);
    expect(document.querySelector(".sp-chart")).toBeNull();
  });
});

describe("the large chart's scale", () => {
  it("steps in round figures from under the lowest", () => {
    expect(roundTicks(3.65, 4.76)).toEqual([3.5, 4, 4.5]);
    expect(roundTicks(45, 96, 6)).toEqual([40, 50, 60, 70, 80, 90]);
    expect(roundTicks(5, 5)).toHaveLength(1);
  });
  it("keeps names apart and inside it", () => {
    expect(spread([100, 105, 300], 330, 20)).toEqual([100, 120, 300]);
    expect(spread([328, 330], 330, 20)).toEqual([310, 330]);
  });
  it("joins what held it back over a blip, and leaves a blip out", () => {
    const points = [1, 1, 1, 1, 1, 0, 1, 1, 0, 0, 0, 0, 0, 1].map((v, i) => ({ t: i * 2000, v }));
    expect(spansOf(points, (i) => points[i].v === 1)).toEqual([{ from: 0, to: 14000 }]);
  });
});
