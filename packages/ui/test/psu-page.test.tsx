// The power supply's page: the watts on its label, typed once and kept with Upgrades, against what the parts can take.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { Reading, UnitFacts } from "@rig/core";
import { WithUnits, openPart } from "./part-units";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");

beforeEach(() => { localStorage.clear(); localStorage.setItem("rig.pc", "demo-atlas"); });
afterEach(() => cleanup());

const open = (client?: DemoClient) => openPart(RigApp, "psu", client);
const watts = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Watts on its label" });
const line = () => document.querySelector(".part-status")!.textContent!;
const figures = () => Object.fromEntries([...document.querySelectorAll(".lv-figs dl > div")].map((d) => [d.querySelector("dt")!.textContent, d.querySelector("dd > b")!.textContent]));
const parts = () => within(screen.getByRole("table", { name: "Watts by part" })).getAllByRole("row").slice(1).map((r) => r.textContent!);
const kept = () => (JSON.parse(localStorage.getItem("rig.shop.demo-atlas") ?? "{}") as { psuW?: number }).psuW;

describe("The power supply's page", { timeout: 20000 }, () => {
  it("asks for the one figure Rig can't read, and guesses nothing from it until it's there", async () => {
    await open();
    expect(watts().value).toBe("");
    expect(line()).toBe("Windows can't see it");
    expect(Object.keys(figures())).toEqual(["Draw now", "At full load", "NVIDIA asks for"]);
  });

  it("says by part what each takes now and at most, and where that's from", async () => {
    await open();
    expect(parts().map((r) => r.replace(/^(Processor|Graphics card)\d+ W/, "$1"))).toEqual(["Processor120 WThe most it may draw for a while", "Graphics card220 WIts power limit as set", "Rest–none75 WAn allowance, not a reading",
      "All at full load–none415 WAdded up", "Short peaks–none570 WThe size of supply that stands them", "NVIDIA asks for–none650 WFor the whole PC with this card"]);
  });

  it("answers in the line under its name as the watts go in, and Upgrades has the same figure", async () => {
    await open();
    fireEvent.change(watts(), { target: { value: "6" } });
    // Half a number isn't a wattage: nothing is kept, and why is said under it.
    expect(kept()).toBeUndefined();
    expect(watts().getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("200 to 2,500 W")).toBeTruthy();
    fireEvent.change(watts(), { target: { value: "650" } });
    expect(kept()).toBe(650);
    expect(line()).toBe("650 W is enough");
    const load = Number(figures()["At full load"]!.replace("W", ""));
    expect(figures()["Room left"]).toBe(`${650 - load}W`);
    // The sizes are one press each.
    fireEvent.click(screen.getByRole("button", { name: "750" }));
    expect(watts().value).toBe("750");
    expect(kept()).toBe(750);
    location.hash = "upgrades"; window.dispatchEvent(new HashChangeEvent("hashchange"));
    await waitFor(() => expect(document.querySelector(".part-page")).toBeNull());
    fireEvent.click(await screen.findByRole("button", { name: /^Power supply/ }, { timeout: 10000 }));
    expect((await screen.findByText(/Your power supply:/)).textContent).toMatch(/750 W/);
  });

  it("says when it's too small, by how much, and shows ones that fit", async () => {
    await open();
    fireEvent.change(watts(), { target: { value: "300" } });
    expect(line()).toContain("Too small for full load");
    expect(figures()["Short by"]).toMatch(/^\d+W$/);
    fireEvent.click(screen.getByRole("button", { name: "See supplies that fit" }));
    expect(await screen.findByRole("heading", { level: 2, name: /^Power suppl/ })).toBeTruthy();
  });

  it("forgets the watts when they're rubbed out", async () => {
    localStorage.setItem("rig.shop.demo-atlas", JSON.stringify({ list: ["a"], psuW: 850 }));
    await open();
    expect(watts().value).toBe("850");
    fireEvent.change(watts(), { target: { value: "" } });
    expect(kept()).toBeUndefined();
    expect(JSON.parse(localStorage.getItem("rig.shop.demo-atlas")!).list).toEqual(["a"]);
    expect(line()).toBe("Windows can't see it");
  });

  it("shows what a supply with its own USB cable says of itself", async () => {
    const unit: UnitFacts = { id: "psu-usb", part: "psu", name: "Corsair HX1000i", facts: { "psu.model": "Corsair HX1000i" }, missing: {} } as unknown as UnitFacts;
    const out: Reading = { id: "out", part: "psu", name: "Total Output", type: "power", value: 212, min: 200, max: 300 } as Reading;
    await open(new WithUnits([unit], [out]));
    expect(document.querySelector(".watt-label")!.textContent).toMatch(/^Corsair HX1000i, watts on its label/);
    expect(figures()["Draw now"]).toBe("212W");
    expect(screen.queryByRole("button", { name: "Add its model…" })).toBeNull();
  });
});
