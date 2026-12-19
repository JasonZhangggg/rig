// The start screen's fan: it turns at one steady speed while Rig loads, and once Rig is ready it becomes the R without
// stopping first. The motion is checked as numbers (fanSpin.ts); the screen is checked as what's on it.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { DRAW, FINISH, LOGO, TURN, fanOutline, stopAt, turnLeft } from "../src/fanSpin";
import { FanRun, MAX_STEP } from "../src/fanPlayer";
import { fanShowing } from "../src/fanOverlay";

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

describe("the fan when the window stalls", () => {
  it("picks up where it was after a stall, so the change into the R still plays rather than being skipped", () => {
    const run = new FanRun(0, 0);
    let now = 0;
    for (; now <= 3000; now += 16) run.frame(now);
    run.loaded();
    run.frame((now += 16));
    const stop = run.stop;
    expect(stop).toBeGreaterThan(run.t - 1e-9);
    // The window freezes for three seconds, longer than the whole change.
    now += 3000;
    const after = run.frame(now);
    expect(after.done).toBe(false);
    expect(run.t).toBeLessThan(stop + MAX_STEP + 0.02);
    // Then it plays the change frame by frame and ends on the R.
    let frames = 0, last = after;
    while (!last.done && frames < 1000) { last = run.frame((now += 16)); frames++; }
    expect(last.done).toBe(true);
    expect(last.outline).toBe(LOGO);
    expect(frames).toBeGreaterThan((FINISH / 0.016) * 0.9);
  });

  it("finishes at once without drawing when Rig loads before the fan has shown", () => {
    const run = new FanRun(0, 250);
    run.loaded();
    expect(run.frame(100)).toEqual({ outline: [], done: true });
  });
});

describe("the start screen", () => {
  // jsdom has no canvas, so the screen is given a stand-in that records what it fills. It has no worker either, so the
  // page draws the fan, as a window without OffscreenCanvas does.
  const fills: number[] = [];
  beforeAll(() => {
    const ctx = { setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() { fills.push(Date.now()); }, fillStyle: "" };
    HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  });
  afterEach(() => { cleanup(); document.documentElement.removeAttribute("data-motion"); });
  const overlay = () => document.querySelector(".fan-overlay") as HTMLElement | null;

  it("shows the turning fan over the logo spot while Rig loads, and the still mark for a problem", async () => {
    const { container, unmount } = render(<Splash text="Reading your PC…" />);
    expect(container.querySelector(".splash-logo svg")).toBeNull();
    expect(overlay()?.querySelector("canvas")).toBeTruthy();
    expect(overlay()?.getAttribute("aria-hidden")).toBe("true");
    unmount();
    // A problem in its place stops the fan in the same change, before it could finish.
    const problem = render(<Splash text="Rig couldn't read this PC." retry={() => {}} />);
    await Promise.resolve();
    expect(problem.container.querySelector(".splash-logo svg")).toBeTruthy();
    expect(overlay()).toBeNull();
  });

  it("keeps the mark still when motion is turned down", () => {
    document.documentElement.dataset.motion = "reduce";
    const { container } = render(<Splash text="Reading your PC…" />);
    expect(container.querySelector(".splash-logo svg")).toBeTruthy();
    expect(overlay()).toBeNull();
  });

  it("keeps turning from one message to the next", async () => {
    const first = render(<Splash text="Starting Rig…" />);
    const canvas = overlay()?.querySelector("canvas");
    first.unmount();
    const second = render(<Splash text="Reading your PC…" />);
    await Promise.resolve();
    expect(overlay()?.querySelector("canvas")).toBe(canvas);
    expect(overlay()?.classList.contains("fan-finishing")).toBe(false);
    second.unmount();
    await Promise.resolve();
  });

  it("once Rig has loaded, shows the app at once with the fan finishing into the R over it, then goes", async () => {
    await waitFor(() => expect(fanShowing()).toBe(false), { timeout: 6000 });
    const { unmount } = render(<Splash text="Starting Rig…" />);
    await new Promise((r) => setTimeout(r, 400));
    unmount();
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    expect(overlay()?.classList.contains("fan-finishing")).toBe(true);
    const before = fills.length;
    await waitFor(() => expect(overlay()).toBeNull(), { timeout: 6000 });
    expect(fills.length - before).toBeGreaterThan(10);
    expect(screen.getByText(/Things to look at/i)).toBeTruthy();
  }, 15_000);
});
