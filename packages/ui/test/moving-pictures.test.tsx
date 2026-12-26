// What moves by itself on Storage and a screen's page: the marks on a drive's lanes, the arrows, the bars and the cable.
// Each runs only while it's on screen in a window that shows, stands still with reduced motion, and is gone with its page.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gamingScreen } from "../../core/test/fixtures/units/display";

vi.mock("../src/state", async (real) => ({ ...(await real<object>()), useAppSelector: (pick: (c: unknown) => unknown) => pick({ pc: { readings: [] } }) }));
vi.mock("../src/components/sheet", async (real) => ({ ...(await real<object>()), useFact: () => ({}) }));
const { LanePipe } = await import("../src/components/LanePipe");
const { CablePipe } = await import("../src/pages/screen/CablePipe");
const { MotionFace } = await import("../src/pages/screen/MotionFace");
const { RateFace } = await import("../src/pages/screen/RateFace");

interface Fake { frames: Keyframe[]; options: KeyframeAnimationOptions; state: "running" | "paused" | "gone"; rate: number }
let made: Fake[] = [], see: (on: boolean) => void = () => {}, hidden = false;
const running = () => made.filter((a) => a.state === "running").length, left = () => made.filter((a) => a.state !== "gone").length;

beforeEach(() => {
  made = []; hidden = false;
  Element.prototype.animate = function (frames, options) {
    const a: Fake = { frames: frames as Keyframe[], options: options as KeyframeAnimationOptions, state: "running", rate: 1 };
    made.push(a);
    return { play: () => { a.state = "running"; }, pause: () => { a.state = "paused"; }, cancel: () => { a.state = "gone"; }, updatePlaybackRate: (r: number) => { a.rate = r; } } as unknown as Animation;
  };
  vi.stubGlobal("IntersectionObserver", class {
    els = new Set<Element>();
    constructor(tell: (e: { target: Element; isIntersecting: boolean }[]) => void) { see = (on) => act(() => tell([...this.els].map((target) => ({ target, isIntersecting: on })))); }
    observe(el: Element) { this.els.add(el); } unobserve(el: Element) { this.els.delete(el); } disconnect() { this.els.clear(); }
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => (hidden ? "hidden" : "visible"));
});
afterEach(() => { cleanup(); delete document.documentElement.dataset.motion; vi.unstubAllGlobals(); vi.restoreAllMocks(); delete (Element.prototype as { animate?: unknown }).animate; });
const hide = (on: boolean) => act(() => { hidden = on; document.dispatchEvent(new Event("visibilitychange")); });

const band = { low: 60, high: 165, below: true };
const RATES = [165, 120, 60];
const drawings: [string, () => JSX.Element, number][] = [
  ["a drive's lanes", () => <LanePipe lanes={4} share={0.2} />, 1],
  ["the arrows", () => <MotionFace rates={RATES} now={165} />, 3],
  ["the bars", () => <RateFace band={band} hz={165} />, 2],
  ["the cable", () => <CablePipe unit={gamingScreen} laptop={false} />, 1],
];

describe.each(drawings)("%s", (_name, draw, count) => {
  const show = () => render(draw());
  it("run while they're on screen, and stop off it, in a hidden window and when they leave the page", () => {
    const { unmount } = show();
    expect(running()).toBe(0);
    see(true);
    expect(running()).toBe(count);
    see(false);
    expect(running()).toBe(0);
    see(true);
    hide(true);
    expect(running()).toBe(0);
    hide(false);
    expect(running()).toBe(count);
    unmount();
    expect(left()).toBe(0);
  });
  it("stand still with reduced motion", () => {
    document.documentElement.dataset.motion = "reduce";
    show();
    see(true);
    expect(running()).toBe(0);
  });
  it("move with transform alone, which the browser does off the page's thread", () => {
    show();
    for (const a of made) for (const f of a.frames) expect(Object.keys(f)).toEqual(["transform"]);
  });
});

describe("the lanes' marks", () => {
  it("go at the traffic's pace, and stop when nothing is read or written", () => {
    const { rerender } = render(<LanePipe lanes={4} share={0.01} />);
    see(true);
    const slow = made[0].rate;
    rerender(<LanePipe lanes={4} share={0.9} />);
    expect(made[0].rate).toBeGreaterThan(slow * 3);
    expect(made).toHaveLength(1);
    rerender(<LanePipe lanes={4} share={0} />);
    expect(running()).toBe(0);
  });
});

describe("the arrows", () => {
  it("take as many steps a second as their rate, and wait on Pause", () => {
    render(<MotionFace rates={RATES} now={165} />);
    see(true);
    const a = made.slice(-3), steps = a.map((x) => Number(/\d+/.exec(x.options.easing as string)![0]) / ((x.options.duration as number) / 1000));
    steps.forEach((s, i) => expect(Math.abs(s - RATES[i])).toBeLessThan(1));
    expect(screen.getByText("165 Hz").parentElement!.textContent).toBe("165 Hz now4 px a step");
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(running()).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(running()).toBe(3);
  });
});

describe("the cable", () => {
  it("runs at the picture's own rate, and says when a bigger one is too much for it", () => {
    render(<CablePipe unit={gamingScreen} laptop={false} />);
    see(true);
    const cable = screen.getByRole("region", { name: "The cable" }), was = made[0].rate;
    expect(cable.textContent).toContain("21 of 25.9 Gb/s, 4.9 to spare");
    fireEvent.click(screen.getByRole("button", { name: "60 Hz" }));
    expect(made[0].rate).toBeLessThan(was / 2);
    fireEvent.click(screen.getByRole("button", { name: "165 Hz" }));
    fireEvent.click(screen.getByRole("button", { name: "4K" }));
    expect(cable.textContent).toContain("Too much: needs DSC");
    fireEvent.click(screen.getByRole("button", { name: "1440p" }));
    expect(cable.textContent).toContain("4.9 to spare");
  });
});
