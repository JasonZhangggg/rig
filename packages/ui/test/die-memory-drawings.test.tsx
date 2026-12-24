// The processor's map of cores, and the memory's slots and timings, as a person reads them.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { dieOf, memorySlots, memoryTimings, type Reading } from "@rig/core";
import { DieMap } from "../src/pages/cpu/DieMap";
import { SlotStrip } from "../src/pages/memory/SlotStrip";
import { Timings } from "../src/pages/memory/Timings";
import { i713700k, i79700, r7950x3d } from "../../core/test/fixtures/units/cpu";
import { jasonRam } from "../../core/test/fixtures/units/ram";
import { cpuUnits } from "../../core/src/demo/units/cpu";

afterEach(cleanup);
const r = (name: string, type: Reading["type"], value: number): Reading => ({ id: name, part: "cpu", name, type, value });
const live = Array.from({ length: 8 }, (_, i) => [r(`CPU Core #${i + 1}`, "load", i === 2 ? 64 : 5), r(`Core #${i + 1}`, "clock", 4700 - i * 100), r(`Core #${i + 1}`, "temperature", 40 + i)]).flat();

describe("the processor's map", () => {
  it("shows an i7-9700's eight cores with clock, load, heat and their own L2, over the L3 they share", () => {
    render(<DieMap die={dieOf(i79700, live)!} />);
    const map = screen.getByRole("group", { name: "Cores now" });
    expect(within(map).getAllByLabelText(/^Core \d: /)).toHaveLength(8);
    expect(within(map).getByLabelText("Core 3: 64% busy, 4.50 GHz, 42°C").textContent).toBe("Core 342°4.50 GHzL2 256 KB64%");
    expect(within(map).getByText("12 MB, shared by every core")).toBeTruthy();
    // One blue bar: the busiest core's.
    expect([...map.querySelectorAll(".is-top")].map((e) => e.getAttribute("aria-label"))).toEqual(["Core 3: 64% busy, 4.50 GHz, 42°C"]);
  });
  it("is one Tab stop, with each core's figures on the arrow keys", () => {
    render(<DieMap die={dieOf(i79700, live)!} />);
    const map = screen.getByRole("group", { name: "Cores now" });
    expect(map.querySelectorAll("[tabindex='0']")).toHaveLength(0);
    fireEvent.keyDown(map, { key: "ArrowRight" });
    expect(document.querySelector(".tip")!.textContent).toMatch(/^Core 1Clock4\.70 GHzBusy5%Temperature40°CL2256 KBThreads1/);
  });
  it("draws E-cores inside the L2 they share, and no dash where a chip gives no heat per core", () => {
    render(<DieMap die={dieOf(i713700k, [])!} />);
    expect(screen.getAllByText("4 MB, shared by 4")).toHaveLength(2);
    expect(screen.getByLabelText("P-core 8").textContent).toBe("P8L2 2 MB");
    expect(document.body.textContent).not.toMatch(/–|NaN|undefined/);
  });
  it("gives each AMD group its own L3 and names the V-Cache on it", () => {
    render(<DieMap die={dieOf(r7950x3d, [r("CCD1 (Tdie)", "temperature", 55), r("CCD2 (Tdie)", "temperature", 47)])!} />);
    expect(screen.getByText("CCD 1").parentElement!.textContent).toBe("CCD 155°");
    expect(screen.getByText("96 MB, 64 MB of it V-Cache, shared by 8 cores")).toBeTruthy();
    expect(screen.getByText("32 MB, shared by 8 cores")).toBeTruthy();
  });
  it("sets a Core Ultra's LP E-cores apart from the shared L3", () => {
    render(<DieMap die={dieOf(cpuUnits("pebble")[0], [])!} />);
    expect(screen.getByText("24 MB, shared by 14 cores")).toBeTruthy();
    const apart = screen.getByRole("region", { name: "Cores of their own" });
    expect(within(apart).getAllByLabelText(/^LP E-core \d$/)).toHaveLength(2);
    expect(within(apart).getByText(/^Outside the L3/)).toBeTruthy();
  });
});

describe("the memory's slots and timings", () => {
  it("shows each slot, free or with its stick", () => {
    render(<SlotStrip slots={memorySlots(jasonRam)!} />);
    expect(within(screen.getByRole("list", { name: "Memory slots" })).getAllByRole("listitem").map((l) => l.textContent)).toEqual([
      "A1 ChannelA-DIMM0Free", "A2 ChannelA-DIMM18 GB CorsairCMK16GX4M2B3000C15SK hynix chips, 1 rank", "B1 ChannelB-DIMM0Free", "B2 ChannelB-DIMM18 GB CorsairCMK16GX4M2B3000C15SK hynix chips, 1 rank",
    ]);
  });
  it("puts now beside the profiles, and says once why the rest of now isn't known", () => {
    render(<Timings table={memoryTimings(jasonRam)!} />);
    expect(screen.getAllByRole("columnheader").slice(1).map((h) => h.textContent)).toEqual(["Now", "XMP 1", "JEDEC"]);
    expect(within(screen.getByRole("row", { name: /^CAS, tCL/ })).getAllByRole("cell").map((c) => c.textContent)).toEqual(["–none", "15", "15"]);
    expect(screen.getAllByText(/which Rig can't read yet/)).toHaveLength(1);
  });
});
