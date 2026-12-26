// What moves by itself: the arrows of a screen's motion test. They run only while they're on
// screen in a window that shows, stand still with reduced motion, and are gone with their page.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { MotionFace } = await import("../src/pages/screen/MotionFace");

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

const RATES = [165, 120, 60];
const drawings: [string, () => JSX.Element, number][] = [
  ["the arrows", () => <MotionFace rates={RATES} now={165} />, 3],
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

describe("the arrows", () => {
  it("take as many steps a second as their rate, and wait on Pause", () => {
    render(<MotionFace rates={RATES} now={165} />);
    see(true);
    const a = made.slice(-3), steps = a.map((x) => Number(/\d+/.exec(x.options.easing as string)![0]) / ((x.options.duration as number) / 1000));
    steps.forEach((s, i) => expect(Math.abs(s - RATES[i])).toBeLessThan(1));
    expect(screen.getByText("165 Hz").parentElement!.textContent).toBe("165 Hz in use4 px a step");
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(running()).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(running()).toBe(3);
  });
});
