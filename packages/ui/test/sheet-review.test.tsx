// What a person who lives in GPU-Z, HWiNFO and CrystalDiskInfo found wrong on the parts' pages, held.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sheetOf, type PC, type Reading, type UnitFacts } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import { fitted, pictureCards } from "../src/components/sheet/picture";
import { jasonDrives } from "../../core/test/fixtures/units/ssd";
import { entriesOf, figure, found, missingIn, unitSheet, type Entry } from "../src/components/sheet";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) => new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");
const { readingsOf } = await import("./part-readings");

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** The demo with its PC changed on the way to the page. */
async function open(at: string, tab?: string, change: (pc: PC) => PC = (pc) => pc, pc = "atlas") {
  localStorage.setItem("rig.pc", `demo-${pc}`);
  const client = new DemoClient(), machines = client.machines.bind(client), watch = client.watch.bind(client);
  client.machines = async () => (await machines()).map(change);
  client.watch = (id, fn) => watch(id, (p) => fn(change(p)));
  location.hash = at;
  render(<RigApp client={client} />);
  await waitFor(() => expect(document.querySelector(".part-page h1")).toBeTruthy());
  if (tab) fireEvent.click(await screen.findByRole("tab", { name: tab }));
  await waitFor(() => expect(document.querySelector(".ps-card")).toBeTruthy());
  return document.querySelector<HTMLElement>(".part-body")!;
}
/** A part's readings, as Performance lists them. */
async function readings(part: string, change: (pc: PC) => PC = (pc) => pc, pc = "atlas") {
  localStorage.setItem("rig.pc", `demo-${pc}`);
  const client = new DemoClient(), machines = client.machines.bind(client), watch = client.watch.bind(client);
  client.machines = async () => (await machines()).map(change);
  client.watch = (id, fn) => watch(id, (p) => fn(change(p)));
  readingsOf(part, client);
  await screen.findByRole("region", { name: "Sensors" });
  return document.querySelector<HTMLElement>("#main")!;
}
const card = (name: string) => screen.getByRole("heading", { name }).closest("section")!;
const reading = (r: Pick<Reading, "id" | "type" | "name"> & { value: number }): Reading => ({ part: "ssd", min: r.value, max: r.value, ...r });

describe("Storage's Sensors", () => {
  it("lists every drive's sensors, each under its drive's name", async () => {
    // As LibreHardwareMonitor numbers them: Windows' disk number is in the sensor's id.
    const two = [reading({ id: "/nvme/0/temperature/0", type: "temperature", name: "Temperature", value: 41 }), reading({ id: "/hdd/1/temperature/0", type: "temperature", name: "Temperature", value: 33 })];
    const body = await readings("ssd", (pc) => ({ ...pc, readings: [...(pc.readings ?? []).filter((r) => r.part !== "ssd"), ...two] }));
    const heads = [...body.querySelectorAll("tr.g")].map((x) => x.textContent);
    expect(heads).toEqual([expect.stringMatching(/^C: .*990 PRO/), expect.stringMatching(/^D: ST4000DM004/)]);
    expect([...body.querySelectorAll("tbody")].map((b) => b.querySelector("td.v")!.textContent)).toEqual(["41.0°C", "33.0°C"]);
  });
  it("shows one temperature for a drive, not the health record's old one beside the one now", async () => {
    await open("pc/ssd", "Drives", (pc) => ({ ...pc, readings: [...(pc.readings ?? []).filter((r) => r.part !== "ssd"), reading({ id: "/nvme/0/temperature/0", type: "temperature", name: "Temperature", value: 51 })] }));
    fireEvent.click(screen.getByRole("button", { name: /^All \d+ counters/ }));
    const row = within(screen.getByRole("table", { name: "Health record" })).getByRole("rowheader", { name: /Temperature/ }).closest("tr")!;
    expect(row.textContent).toContain("51°C");
  });
});

describe("a PC where Rig reads one drive's sensors of two", () => {
  it("never gives that drive's heat and hours to the other", async () => {
    const body = await readings("ssd");
    expect([...body.querySelectorAll("tr.g")].map((x) => x.textContent)).toEqual([expect.stringMatching(/^C: .*990 PRO/)]);
  });
});

describe("while the helper's first read runs", () => {
  const first = ({ units: _none, ...pc }: PC): PC => ({ ...pc, unitsReading: true });
  it("keeps the deep groups as lines, not a page of their hundred empty rows", async () => {
    const body = await open("pc/gpu", undefined, first);
    expect(screen.getByRole("button", { name: /DirectX in detail/ })).toHaveProperty("disabled", true);
    // Its driver keeps its place, and nothing says a value can't be had before it was asked for.
    expect(card("Driver and screens").querySelectorAll(".ps-row").length).toBeGreaterThan(4);
    expect(body.textContent).not.toMatch(/with no value|can't tell/);
  });
});

describe("the graphics card", () => {
  it("never says the processor reaches more memory than the card has", async () => {
    await open("pc/gpu");
    expect(within(card("Resizable BAR")).getByText("The processor reaches all 12 GB at once")).toBeTruthy();
  });
  it("gives a resting link one version everywhere", async () => {
    const body = await open("pc/gpu");
    expect(screen.getByRole("table", { name: /PCIe/ }).textContent).toContain("1.1, now");
    expect(body.textContent).toContain("x16");
    cleanup();
    const list = await readings("gpu");
    expect(list.querySelector('[data-sensor="gpu.link"]')?.textContent ?? list.textContent).toContain("PCIe x16 1.1");
  });
  it("says a sleeping card's sensors come back when it wakes, not that it lacks them", async () => {
    await readings("gpu", undefined, "comet");
    expect(screen.getByRole("button", { name: /^Asleep \(\d+\)$/ })).toBeTruthy();
  });
});

describe("words", () => {
  it("calls two threads a core by AMD's name on an AMD processor", async () => {
    await open("pc/cpu");
    expect(card("In Windows").textContent).toContain("SMT");
    expect(card("In Windows").textContent).not.toContain("Hyper-Threading");
  });
  it("gives each reason once, with all it's true of, and whose it is when only some lack it", () => {
    const stick = (id: string, facts: UnitFacts["facts"]) => unitSheet({ part: "ram", id, name: id, kind: "stick", facts });
    const why = { why: "unsupported", say: "This stick doesn't say" } as const;
    const found = missingIn([stick("A1", { "ram.part": why, "ram.serial": why }), stick("B1", { "ram.part": "X", "ram.serial": why })]).find((m) => m.say === why.say)!;
    expect(found.names).toEqual(["Part number, A1", "Serial number"]);
  });
  it("finds a value the way people type it: without its comma, or by the short name", () => {
    const at = (label: string, text: string, what?: string): Entry => ({ key: label, id: label, unit: "x", where: "Clocks", label, text, what });
    expect(found([at("Read speed", "7,450 MB/s")], "7450")).toHaveLength(1);
    const gpu = sheetOf({ part: "gpu", id: "x", name: "NVIDIA GeForce RTX 3070", facts: { "gpu.memory.size": 8192, "gpu.rebar.on": false } } satisfies UnitFacts);
    const all = gpu.groups.flatMap((g) => g.rows).map((r) => at(r.label, r.text ?? "", r.what));
    expect(found(all, "vram").map((e) => e.label)).toContain("Memory size");
    expect(found(all, "rebar").map((e) => e.label)).toContain("Resizable BAR");
  });
  it("finds a drive's counter by its name, with what it reads and not its raw bytes", () => {
    const drive = sheetOf(jasonDrives[0]), hit = found(entriesOf(drive), "reallocated")[0];
    expect([hit.label, hit.text]).toEqual(["Reallocated sectors", "0, now 100, worst 100, limit 10"]);
  });
  it("keeps a multiplier's decimals as it passes a whole number, and gives a count none", () => {
    expect([figure(29, "factor", "cpu", false), figure(28.6, "factor", "cpu", false), figure(1412, "factor", "ssd", true)]).toEqual(["29.00", "28.60", "1,412"]);
  });
});

describe("the saved picture", () => {
  it("cuts a long name to its card instead of running over the next one", () => {
    const width = (t: string) => t.length * 7;
    expect(fitted("Seagate FireCuda 520 SSD ZP2000GM30002", 140, width)).toBe("Seagate FireCuda 52…");
    expect(fitted("CT500MX500SSD1", 140, width)).toBe("CT500MX500SSD1");
    expect(pictureCards(sheetOf({ part: "ssd", id: "0", name: "A", kind: "nvme", facts: { "ssd.model": "A" } }))[0].title).toBe("Drive");
  });
});

describe("Fahrenheit", () => {
  it("covers what's said beside a value too", async () => {
    localStorage.setItem("rig.tempUnit", "f");
    const body = await open("pc/gpu", "Specs");
    const limit = body.querySelector('[data-fact~="gpu.limit.temp"]')!;
    expect(limit.textContent).toMatch(/°F/);
    expect(body.textContent).not.toMatch(/\d°C(?!ool)/);
  });
});
