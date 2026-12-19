// The start screen's fan: it turns at one steady speed while Rig loads, and once Rig is ready it becomes the R without
// stopping first. The motion is checked as numbers (fanSpin.ts); the screen is checked as what's on it.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { DRAW, FINISH, LOGO, TURN, fanOutline, stopAt, turnLeft } from "../src/fanSpin";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp, Splash } = await import("../src/App");

/** How fast the fan turns at t, in turns a second. */
const speed = (t: number, stop: number) => (turnLeft(t + 0.001, stop) - turnLeft(t - 0.001, stop)) / 0.002 / (2 * Math.PI);

describe("the fan's motion", () => {
  it("turns at one steady speed for as long as Rig is loading", () => {
    const speeds = [0.5, 1, 2, 4, 8, 30].map((t) => speed(t, Infinity));
    for (const s of speeds) expect(s).toBeCloseTo(1 / TURN, 6);
  });

  it("draws the ring at an even pace, from nothing to a whole ring", () => {
    expect(fanOutline(0)).toEqual([]);
    const width = (t: number) => { const o = fanOutline(t); return o.length; };
    expect(width(DRAW / 3)).toBeGreaterThan(0);
    expect(width(DRAW / 2)).toBeGreaterThan(width(DRAW / 3));
    expect(width(DRAW + 0.5)).toBe(width(DRAW + 3));
  });

  it("goes from the spin into the R without ever stopping, and ends upright as the R", () => {
    for (const loaded of [0.3, 1.6, 3, 4.6, 12.34]) {
      const stop = stopAt(loaded);
      // It waits at most one turn after Rig is ready, and never starts the change before the ring is whole.
      expect(stop).toBeGreaterThanOrEqual(Math.max(loaded, DRAW));
      expect(stop - Math.max(loaded, DRAW + 0.25)).toBeLessThan(TURN + 1e-9);
      // The speed carries straight on into the ease-out, then only falls, reaching nothing just as it's upright.
      expect(speed(stop - 0.01, stop)).toBeCloseTo(speed(stop + 0.01, stop), 1);
      let last = Infinity;
      for (let t = stop; t < stop + 1.05; t += 0.05) { const s = speed(t, stop); expect(s).toBeGreaterThan(0); expect(s).toBeLessThanOrEqual(last + 1e-9); last = s; }
      expect(turnLeft(stop + FINISH, stop)).toBeCloseTo(0, 9);
      expect(fanOutline(stop + FINISH, stop)).toBe(LOGO);
      // Just before the end it's already the R's shape, give or take its last settle.
      const near = fanOutline(stop + FINISH - 0.02, stop);
      const off = Math.max(...near.map((p, i) => Math.hypot(p[0] - LOGO[i][0], p[1] - LOGO[i][1])));
      expect(off).toBeLessThan(6);
    }
  });
});

describe("the start screen", () => {
  // jsdom has no canvas, so the screen is given a stand-in that records what it fills.
  const fills: number[] = [];
  beforeAll(() => {
    const ctx = { setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() { fills.push(Date.now()); }, fillStyle: "" };
    HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  });
  afterEach(() => { cleanup(); document.documentElement.removeAttribute("data-motion"); });

  it("shows the turning fan while Rig loads, and the still mark for a problem", () => {
    const { container, unmount } = render(<Splash text="Reading your PC…" />);
    expect(container.querySelector(".splash-logo canvas")).toBeTruthy();
    expect(container.querySelector(".splash-logo svg")).toBeNull();
    unmount();
    const problem = render(<Splash text="Rig couldn't read this PC." retry={() => {}} />);
    expect(problem.container.querySelector(".splash-logo svg")).toBeTruthy();
    expect(problem.container.querySelector(".splash-logo canvas")).toBeNull();
  });

  it("keeps the mark still when motion is turned down", () => {
    document.documentElement.dataset.motion = "reduce";
    const { container } = render(<Splash text="Reading your PC…" />);
    expect(container.querySelector(".splash-logo svg")).toBeTruthy();
    expect(container.querySelector(".splash-logo canvas")).toBeNull();
  });

  it("once Rig has loaded, shows the app at once with the fan finishing into the R over it, then goes", async () => {
    const { unmount } = render(<Splash text="Starting Rig…" />);
    await new Promise((r) => setTimeout(r, 400));
    unmount();
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    const finish = document.querySelector(".splash-finish") as HTMLElement;
    expect(finish).toBeTruthy();
    // It's only the picture: screen readers go straight to the app.
    expect(finish.getAttribute("aria-hidden")).toBe("true");
    await waitFor(() => expect(document.querySelector(".splash-finish")).toBeNull(), { timeout: 4500 });
    expect(fills.length).toBeGreaterThan(5);
    expect(screen.getByText(/Things to look at/i)).toBeTruthy();
  }, 10_000);
});
