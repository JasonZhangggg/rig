// The processor's page: a cell for each core with how busy it is, its clock and heat on a point, and the fastest
// clock beside the chip's base speed.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function openCpu() {
  location.hash = "pc";
  render(<RigApp client={new DemoClient()} />);
  fireEvent.click(await screen.findByRole("button", { name: /^Processor/ }, { timeout: 10000 }));
  await screen.findByRole("heading", { level: 1, name: /Ryzen/ });
  return screen.findByRole("list", { name: "Processor now" }, { timeout: 10000 });
}

describe("The processor's page", { timeout: 15000 }, () => {
  it("shows each core with how busy it is and its clock, and the fastest clock beside the base speed", async () => {
    const now = await openCpu();
    const cells = within(now).getAllByLabelText(/^Core \d: \d+% busy, \d\.\d+ GHz$/);
    // The demo's Ryzen 7 7800X3D has eight cores.
    expect(cells.map((c) => c.textContent)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8"]);
    expect(within(now).getByText(/^Busiest \d+%$/)).toBeTruthy();
    expect(within(now).getByText(/^Fastest core at/).textContent).toMatch(/^Fastest core at \d\.\d+ GHz \(base speed 4\.2 GHz\)\.$/);
    // Windows gives the base clock, which cores pass under load: it is never offered as a ceiling.
    expect(within(now).queryByText(/at most/)).toBeNull();
  });

  it("gives a core's figures on a point or focus", async () => {
    const now = await openCpu();
    const first = within(now).getAllByLabelText(/^Core 1:/)[0];
    fireEvent.focus(first);
    const tip = document.querySelector(".tip")!;
    expect(tip.textContent).toMatch(/Core 1/);
    expect(tip.textContent).toMatch(/Busy\s*\d+%/);
    expect(tip.textContent).toMatch(/Clock\s*\d\.\d+ GHz/);
  });

  it("gives each core's heat in the unit picked, on a chip that reads it per core", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    localStorage.setItem("rig.tempUnit", "f");
    location.hash = "pc";
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Processor/ }, { timeout: 10000 }));
    const now = await screen.findByRole("list", { name: "Processor now" }, { timeout: 10000 });
    const first = within(now).getAllByLabelText(/^(P-)?Core 1:/)[0];
    expect(first.getAttribute("aria-label")).toMatch(/, \d+°F$/);
  });
});
