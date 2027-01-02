// The processor's sensors: rows off screen wait.
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Reading } from "@rig/core";
import { i79700 } from "../../core/test/fixtures/units/cpu";
import { WithUnits } from "./part-units";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
const { readingsOf } = await import("./part-readings");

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
    const client = new WithUnits([i79700], [r("temperature", "CPU Package", 11), r("temperature", "Core Max", 11), ...loads(8, () => 11)]), watch = client.watch.bind(client);
    client.watch = (id, cb) => watch(id, (pc) => { say = (v) => cb({ ...pc, readings: pc.readings?.map((x) => (x.part === "cpu" ? { ...x, value: v } : x)) }); cb(pc); });
    readingsOf("cpu", client);
    await screen.findByRole("region", { name: "Sensors" }, { timeout: 10000 });
    const shown = () => within(screen.getByRole("region", { name: "Sensors" })).getAllByRole("row").find((x) => x.querySelector(".v"))!.querySelector(".v")!.textContent;
    await waitFor(() => expect(shown()).toContain("11"));
    seen(false); act(() => say(77));
    expect(shown()).toContain("11");
    seen(true);
    expect(shown()).toContain("77");
  });
});
