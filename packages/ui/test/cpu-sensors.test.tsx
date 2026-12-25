// The processor's sensors: rows off screen wait, and what the recorder draws of them.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sensorRows, type Reading, type UnitFacts } from "@rig/core";
import { i79700 } from "../../core/test/fixtures/units/cpu";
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

describe("the processor's recorder", () => {
  const rows = (unit: UnitFacts, readings: Reading[]) => cpuRecording(sensorRows("cpu", unit.name, readings), unit).lanes;
  it("follows the average clock Windows gives, never one core in its place", () => {
    const clock = rows(i79700, [r("load", "CPU Total", 40), r("clock", "Core #1 Clock", 4300), r("clock", "CPU Clock", 3712.6)]).find((l) => l.name === "Clock");
    expect((clock as { row: { reading?: Reading | null } }).row.reading?.value).toBe(3712.6);
  });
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
