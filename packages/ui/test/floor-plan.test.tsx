// The processor's floor plan on every kind of chip, when its light may move, and what the recorder says of it.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sensorRows, type Reading, type UnitFacts } from "@rig/core";
import { cpuUnits } from "../../core/src/demo/units/cpu";
import { cpuShape } from "../../core/src/demo/units/cpuShape";
import { demoUnit } from "../../core/src/demo/units/fill";
import { i713700k, i79700, r7950x3d } from "../../core/test/fixtures/units/cpu";
import { cpuRecording } from "../src/pages/cpu/recording";
import { openPart, WithUnits } from "./part-units";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");

let seen: (on: boolean) => void = () => {};
beforeEach(() => {
  location.hash = ""; localStorage.clear(); window.scrollTo = () => {};
  vi.stubGlobal("IntersectionObserver", class { els = new Set<Element>(); constructor(cb: (e: { target: Element; isIntersecting: boolean }[]) => void) { const was = seen; seen = (on) => { was(on); act(() => cb([...this.els].map((target) => ({ target, isIntersecting: on })))); }; } observe(e: Element) { this.els.add(e); } unobserve(e: Element) { this.els.delete(e); } disconnect() { this.els.clear(); } });
});
afterEach(() => { cleanup(); seen = () => {}; vi.unstubAllGlobals(); vi.restoreAllMocks(); document.documentElement.removeAttribute("data-motion"); });

const r = (type: Reading["type"], name: string, value: number, text?: string): Reading => ({ id: `${type} ${name}`, part: "cpu", name, type, value, ...(text ? { text } : {}) });
const loads = (n: number, at: (i: number) => number) => Array.from({ length: n }, (_, i) => r("load", `CPU Core #${i + 1}`, at(i)));
const draw = async (unit: UnitFacts, readings: Reading[] = []) => {
  const page = await openPart(RigApp, "cpu", new WithUnits([unit], readings)), map = await screen.findByRole("group", { name: "Floor plan" });
  expect(page.textContent).not.toMatch(/NaN|undefined|null/);
  return { map, cores: (re: RegExp) => within(map).queryAllByRole("button", { name: re }) };
};
/** How brightly a core is lit, 0 to 1. */
const light = (b: HTMLElement) => Number(b.querySelector<HTMLElement>(".die-lit")!.style.opacity);

describe("the sensors table", { timeout: 20000 }, () => {
  it("lets rows off screen wait, and has them right when they come into view", async () => {
    let say: (v: number) => void = () => {};
    const client = new WithUnits([i79700], loads(8, () => 11)), watch = client.watch.bind(client);
    client.watch = (id, cb) => watch(id, (pc) => { say = (v) => cb({ ...pc, readings: pc.readings?.map((x) => (x.part === "cpu" ? { ...x, value: v } : x)) }); cb(pc); });
    await openPart(RigApp, "cpu", client);
    fireEvent.click(screen.getByRole("tab", { name: "Sensors" }));
    const core = () => within(screen.getByRole("region", { name: "Sensors" })).getAllByRole("row").find((x) => /^(CPU )?Core #?1\b/.test(x.textContent!))!.querySelector(".v")!.textContent;
    await waitFor(() => expect(core()).toBe("11%"));
    seen(false); act(() => say(77));
    expect(core()).toBe("11%");
    seen(true);
    expect(core()).toBe("77%");
  });
});

describe("the floor plan", { timeout: 20000 }, () => {
  it("names the memory the PC has, of the kinds the chip takes", async () => {
    const [chip] = cpuUnits("pebble"), ram = { id: "lp", part: "ram", kind: "all", name: "Memory", facts: { "ram.type": "LPDDR5", "ram.speed": 7467 } } as unknown as UnitFacts;
    const client = new WithUnits([chip, ram], []), watch = client.watch.bind(client);
    client.watch = (id, cb) => watch(id, (pc) => cb({ ...pc, units: pc.units?.filter((u) => u.part !== "ram" || u.id === "lp") }));
    await openPart(RigApp, "cpu", client);
    const memory = within(await screen.findByRole("group", { name: "Floor plan" })).getByRole("button", { name: /^Memory/ });
    expect(memory.textContent).toBe("MemoryLPDDR5X-7467");
  });
  it("lights each core by its work", async () => {
    const { cores } = await draw(i79700, loads(8, (i) => (i === 2 ? 64 : i === 5 ? 100 : 5)));
    const [first, , third, , , sixth] = cores(/^Core \d,/);
    expect(light(sixth)).toBe(1);
    expect(light(third)).toBeGreaterThan(0.6);
    expect(light(first)).toBeLessThan(0.1);
  });

  it("draws the small cores in blocks of four, inside the L2 they share", async () => {
    const { map, cores } = await draw(i713700k);
    expect([cores(/^P-core/).length, cores(/^E-core/).length]).toEqual([8, 8]);
    expect(within(map).getAllByText("4 MB").map((e) => within(e.closest<HTMLElement>(".die-cluster")!).getAllByRole("button").length)).toEqual([4, 4]);
  });

  it("gives each AMD group its own L3, heat and V-Cache", async () => {
    const { map } = await draw(r7950x3d, [r("temperature", "CCD1 (Tdie)", 55), r("temperature", "CCD2 (Tdie)", 47)]);
    const [one, two] = [/^CCD 1/, /^CCD 2/].map((n) => within(map).getByText(n, { selector: "b" }).closest<HTMLElement>(".die-slab")!);
    expect([one, two].map((g) => [g.querySelector(".die-name")!.textContent, within(g).getByRole("button", { name: /^L3 cache/ }).textContent, within(g).getAllByRole("button", { name: /^Core/ }).length])).toEqual([
      ["CCD 155°", "L3 cache96 MB, 64 MB of it V-Cache", 8], ["CCD 247°", "L3 cache32 MB, shared by 8 cores", 8],
    ]);
  });

  it("sets a laptop chip's low power cores apart, outside the L3", async () => {
    const { map } = await draw(cpuUnits("pebble")[0]);
    expect(within(within(map).getByRole("group", { name: "Low power cores" })).getAllByRole("button")).toHaveLength(2);
    expect(within(map).getByText("24 MB, shared by 14 cores")).toBeTruthy();
  });

  it("fits 96 cores, each still named and pressed on its own", async () => {
    const big = demoUnit("cpu", "cpu", "AMD Ryzen Threadripper PRO 7995WX 96-Cores", { "cpu.vendor": "AuthenticAMD", "cpu.cores": 96, "cpu.threads": 192, ...cpuShape(Array.from({ length: 12 }, (_, g) => ({ kind: "Core", cores: 8, smt: 2, l1d: [32, 8], l1i: [32, 8], l2: [1024, 8], l3: { group: g, size: [32768, 16] } })) as Parameters<typeof cpuShape>[0]) }, []);
    const { cores } = await draw(big);
    expect(cores(/^Core \d+$/)).toHaveLength(96);
    fireEvent.click(cores(/^Core 96$/)[0]);
    expect(screen.getByRole("region", { name: "Core 96's own" })).toBeTruthy();
  });

  it("draws cores alone where Windows doesn't say how they sit", async () => {
    const plain = demoUnit("cpu", "cpu", "Some Processor 9000", { "cpu.cores": 6, "cpu.threads": 6 }, []);
    const { map, cores } = await draw(plain, loads(6, () => 30));
    expect(cores(/^Core \d, 30% busy$/)).toHaveLength(6);
    expect(within(map).queryByRole("button", { name: /^L3/ })).toBeNull();
  });
});

describe("the floor plan's light", { timeout: 20000 }, () => {
  const moves = (map: HTMLElement) => map.parentElement!.hasAttribute("data-moves");
  it("fades only while it's on screen, in a window that shows, with motion on", async () => {
    const { map } = await draw(i79700, loads(8, () => 50));
    expect(moves(map)).toBe(false);
    seen(true); expect(moves(map)).toBe(true);
    seen(false); expect(moves(map)).toBe(false);
    seen(true);
    const shows = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange")); expect(moves(map)).toBe(false);
    shows.mockReturnValue("visible");
    fireEvent(document, new Event("visibilitychange")); expect(moves(map)).toBe(true);
    await act(async () => { document.documentElement.setAttribute("data-motion", "reduce"); });
    expect(moves(map)).toBe(false);
  });
  it("stops when its page is left", async () => {
    const { map } = await draw(i79700, loads(8, () => 50));
    seen(true); expect(moves(map)).toBe(true);
    cleanup();
    expect(moves(map)).toBe(false);
  });
});

describe("the processor's recorder", () => {
  const rows = (unit: UnitFacts, readings: Reading[]) => cpuRecording(sensorRows("cpu", unit.name, readings), unit).lanes;
  it("lights a row for each core, over power, heat and clock against their limits", () => {
    const lanes = rows(i79700, [...loads(8, () => 40), r("load", "CPU Total", 40), r("power", "CPU Package", 60), r("temperature", "CPU Package", 60), r("clock", "Core #1", 4300)]);
    expect(lanes.map((l) => l.name)).toEqual(["Cores", "Power", "Heat", "Core 1 clock"]);
    expect(lanes[0]).toHaveProperty("rows.length", 8);
    expect(lanes[1]).toMatchObject({ marks: [{ at: 65, words: "long limit" }, { at: 130, words: "limit" }] });
  });
  it("leaves the rows out for a chip with too many cores to tell apart, and draws nothing with no readings", () => {
    expect(rows(i79700, [...loads(64, () => 40), r("load", "CPU Total", 40)]).map((l) => l.name)).toEqual(["Load"]);
    expect(rows(i79700, [])).toEqual([]);
  });
});
